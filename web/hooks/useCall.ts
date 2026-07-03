"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CallPeerInfo, CallSignalData } from "@liveboard/shared";
import { getAppSocket } from "../lib/app-socket";

export interface RemotePeer {
  id: string;
  name: string;
  stream: MediaStream | null;
  /** AV status, signaled by the peer; undefined until their first update */
  micOn?: boolean;
  camOn?: boolean;
  screenOn?: boolean;
  handUp?: boolean;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

/**
 * Mesh WebRTC call scoped to one conversation. The server only relays
 * signaling (offer/answer/ICE); media flows directly between browsers.
 * Protocol: the newcomer receives `call:peers` and sends an offer to each
 * existing member, so exactly one side of every pair initiates — no glare.
 * Screen share swaps the outgoing video track via replaceTrack, so no
 * renegotiation is needed while a camera track exists.
 */
export function useCall(convId: string | null) {
  const [inCall, setInCall] = useState(false);
  const [peers, setPeers] = useState<Record<string, RemotePeer>>({});
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [screenOn, setScreenOn] = useState(false);
  const [handUp, setHandUp] = useState(false);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [callError, setCallError] = useState<string | null>(null);

  const pcs = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localRef = useRef<MediaStream | null>(null);
  const screenRef = useRef<MediaStreamTrack | null>(null);
  const avState = useRef({ micOn: true, camOn: true, screenOn: false, handUp: false });
  const activeConv = useRef<string | null>(null);

  const sendSignal = useCallback((to: string, data: CallSignalData) => {
    if (activeConv.current)
      getAppSocket()?.emit("call:signal", { convId: activeConv.current, to, data });
  }, []);

  /** Tell every peer (or one newcomer) about our current mic/cam/screen state. */
  const broadcastState = useCallback(
    (to?: string) => {
      const data: CallSignalData = { kind: "state", ...avState.current };
      if (to) sendSignal(to, data);
      else for (const id of pcs.current.keys()) sendSignal(id, data);
    },
    [sendSignal]
  );

  const closePeer = useCallback((id: string) => {
    pcs.current.get(id)?.close();
    pcs.current.delete(id);
    setPeers((p) => {
      const next = { ...p };
      delete next[id];
      return next;
    });
  }, []);

  const createPeer = useCallback(
    (peer: CallPeerInfo, initiator: boolean) => {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      pcs.current.set(peer.id, pc);
      setPeers((p) => ({ ...p, [peer.id]: { id: peer.id, name: peer.name, stream: null } }));

      for (const track of localRef.current?.getTracks() ?? [])
        pc.addTrack(track, localRef.current!);
      // If we're mid-screen-share when they join, they should get the screen.
      if (screenRef.current) {
        const sender = pc.getSenders().find((s) => s.track?.kind === "video");
        void sender?.replaceTrack(screenRef.current);
      }

      pc.ontrack = (e) => {
        const stream = e.streams[0] ?? null;
        setPeers((p) => (p[peer.id] ? { ...p, [peer.id]: { ...p[peer.id]!, stream } } : p));
      };
      pc.onicecandidate = (e) => {
        if (e.candidate) sendSignal(peer.id, { kind: "ice", candidate: e.candidate.toJSON() });
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "failed") closePeer(peer.id);
      };
      // Renegotiate when tracks are added later (e.g. audio-only user starts
      // sharing a screen). The initial offer is created explicitly below, so
      // skip until the first handshake is done.
      pc.onnegotiationneeded = () => {
        if (!pc.remoteDescription) return;
        void (async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            sendSignal(peer.id, { kind: "offer", sdp: offer.sdp ?? "" });
          } catch {
            // peer went away mid-renegotiation
          }
        })();
      };

      if (initiator) {
        void (async () => {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal(peer.id, { kind: "offer", sdp: offer.sdp ?? "" });
        })();
      }
      broadcastState(peer.id);
      return pc;
    },
    [sendSignal, closePeer, broadcastState]
  );

  /* Socket wiring — bound for the life of the hook, gated on the active call. */
  useEffect(() => {
    const socket = getAppSocket();
    if (!socket) return;

    const onPeers = ({ convId: cid, peers: existing }: { convId: string; peers: CallPeerInfo[] }) => {
      if (cid !== activeConv.current) return;
      for (const peer of existing) createPeer(peer, true);
    };
    const onJoined = ({ convId: cid, peer }: { convId: string; peer: CallPeerInfo }) => {
      if (cid !== activeConv.current) return;
      createPeer(peer, false); // they will offer to us
    };
    const onLeft = ({ convId: cid, id }: { convId: string; id: string }) => {
      if (cid === activeConv.current) closePeer(id);
    };
    const onSignal = async ({
      convId: cid,
      from,
      data,
    }: {
      convId: string;
      from: string;
      data: CallSignalData;
    }) => {
      if (cid !== activeConv.current) return;
      if (data.kind === "state") {
        setPeers((p) =>
          p[from]
            ? {
                ...p,
                [from]: {
                  ...p[from]!,
                  micOn: data.micOn,
                  camOn: data.camOn,
                  screenOn: data.screenOn,
                  handUp: data.handUp ?? false,
                },
              }
            : p
        );
        return;
      }
      const pc = pcs.current.get(from);
      if (!pc) return;
      try {
        if (data.kind === "offer") {
          await pc.setRemoteDescription({ type: "offer", sdp: data.sdp });
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal(from, { kind: "answer", sdp: answer.sdp ?? "" });
        } else if (data.kind === "answer") {
          await pc.setRemoteDescription({ type: "answer", sdp: data.sdp });
        } else if (data.kind === "ice" && data.candidate) {
          await pc.addIceCandidate(data.candidate as RTCIceCandidateInit);
        }
      } catch {
        // Signaling race (e.g. peer left mid-negotiation) — connection state
        // handler will clean up if the link is actually dead.
      }
    };
    const onCount = ({ convId: cid, count }: { convId: string; count: number }) =>
      setCounts((c) => ({ ...c, [cid]: count }));

    socket.on("call:peers", onPeers);
    socket.on("call:peer-joined", onJoined);
    socket.on("call:peer-left", onLeft);
    socket.on("call:signal", onSignal);
    socket.on("call:count", onCount);
    return () => {
      socket.off("call:peers", onPeers);
      socket.off("call:peer-joined", onJoined);
      socket.off("call:peer-left", onLeft);
      socket.off("call:signal", onSignal);
      socket.off("call:count", onCount);
    };
  }, [createPeer, closePeer, sendSignal]);

  const leave = useCallback(() => {
    if (activeConv.current) getAppSocket()?.emit("call:leave", { convId: activeConv.current });
    for (const pc of pcs.current.values()) pc.close();
    pcs.current.clear();
    screenRef.current?.stop();
    screenRef.current = null;
    for (const track of localRef.current?.getTracks() ?? []) track.stop();
    localRef.current = null;
    activeConv.current = null;
    avState.current = { micOn: true, camOn: true, screenOn: false, handUp: false };
    setLocalStream(null);
    setPeers({});
    setInCall(false);
    setMicOn(true);
    setCamOn(true);
    setScreenOn(false);
    setHandUp(false);
  }, []);

  /** Join the room; `withMic`/`withCam` are the lobby's pre-join choices. */
  const join = useCallback(
    async (withMic = true, withCam = true) => {
      if (!convId || activeConv.current) return;
      setCallError(null);
      let stream: MediaStream;
      let gotVideo = true;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          gotVideo = false;
        } catch {
          setCallError("Microphone/camera access was denied — check browser permissions.");
          return;
        }
      }
      // Honor the lobby toggles: tracks stay attached but disabled, so they
      // can be flipped on mid-call without renegotiation.
      const startMic = withMic;
      const startCam = gotVideo && withCam;
      for (const t of stream.getAudioTracks()) t.enabled = startMic;
      for (const t of stream.getVideoTracks()) t.enabled = startCam;

      localRef.current = stream;
      avState.current = { micOn: startMic, camOn: startCam, screenOn: false, handUp: false };
      setLocalStream(stream);
      setMicOn(startMic);
      setCamOn(startCam);
      activeConv.current = convId;
      setInCall(true);
      getAppSocket()?.emit("call:join", { convId });
    },
    [convId]
  );

  const toggleMic = useCallback(() => {
    setMicOn((on) => {
      for (const t of localRef.current?.getAudioTracks() ?? []) t.enabled = !on;
      avState.current.micOn = !on;
      broadcastState();
      return !on;
    });
  }, [broadcastState]);

  const toggleCam = useCallback(() => {
    setCamOn((on) => {
      for (const t of localRef.current?.getVideoTracks() ?? []) t.enabled = !on;
      avState.current.camOn = !on;
      broadcastState();
      return !on;
    });
  }, [broadcastState]);

  const toggleHand = useCallback(() => {
    setHandUp((up) => {
      avState.current.handUp = !up;
      broadcastState();
      return !up;
    });
  }, [broadcastState]);

  /** Swap every outgoing video sender to a given track (camera or screen). */
  const replaceVideoTrack = useCallback((track: MediaStreamTrack | null) => {
    for (const pc of pcs.current.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) void sender.replaceTrack(track);
      else if (track && localRef.current) pc.addTrack(track, localRef.current);
    }
  }, []);

  const stopScreenShare = useCallback(() => {
    if (!screenRef.current) return;
    screenRef.current.stop();
    screenRef.current = null;
    replaceVideoTrack(localRef.current?.getVideoTracks()[0] ?? null);
    setLocalStream(localRef.current);
    avState.current.screenOn = false;
    broadcastState();
    setScreenOn(false);
  }, [replaceVideoTrack, broadcastState]);

  const toggleScreen = useCallback(async () => {
    if (screenRef.current) {
      stopScreenShare();
      return;
    }
    let display: MediaStream;
    try {
      display = await navigator.mediaDevices.getDisplayMedia({ video: true });
    } catch {
      return; // user dismissed the picker
    }
    const track = display.getVideoTracks()[0];
    if (!track) return;
    screenRef.current = track;
    track.onended = () => stopScreenShare(); // browser's own "Stop sharing" bar
    replaceVideoTrack(track);
    // Local preview shows the screen (+ existing mic audio).
    setLocalStream(new MediaStream([track, ...(localRef.current?.getAudioTracks() ?? [])]));
    avState.current.screenOn = true;
    broadcastState();
    setScreenOn(true);
  }, [replaceVideoTrack, stopScreenShare, broadcastState]);

  /* Leaving the page or switching conversations ends the call. */
  useEffect(() => {
    if (inCall && activeConv.current && convId !== activeConv.current) leave();
  }, [convId, inCall, leave]);
  useEffect(() => () => leave(), [leave]);

  return {
    inCall,
    peers: Object.values(peers),
    localStream,
    micOn,
    camOn,
    screenOn,
    handUp,
    counts,
    callError,
    join,
    leave,
    toggleMic,
    toggleCam,
    toggleScreen,
    toggleHand,
  };
}
