"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { CallPeerInfo, CallSignalData } from "@liveboard/shared";
import { getAppSocket } from "../lib/app-socket";

export interface RemotePeer {
  id: string;
  name: string;
  stream: MediaStream | null;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

/**
 * Mesh WebRTC call scoped to one conversation. The server only relays
 * signaling (offer/answer/ICE); media flows directly between browsers.
 * Protocol: the newcomer receives `call:peers` and sends an offer to each
 * existing member, so exactly one side of every pair initiates — no glare.
 */
export function useCall(convId: string | null) {
  const [inCall, setInCall] = useState(false);
  const [peers, setPeers] = useState<Record<string, RemotePeer>>({});
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [callError, setCallError] = useState<string | null>(null);

  const pcs = useRef<Map<string, RTCPeerConnection>>(new Map());
  const localRef = useRef<MediaStream | null>(null);
  const activeConv = useRef<string | null>(null);

  const sendSignal = useCallback((to: string, data: CallSignalData) => {
    if (activeConv.current)
      getAppSocket()?.emit("call:signal", { convId: activeConv.current, to, data });
  }, []);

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

      if (initiator) {
        void (async () => {
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          sendSignal(peer.id, { kind: "offer", sdp: offer.sdp ?? "" });
        })();
      }
      return pc;
    },
    [sendSignal, closePeer]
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
    for (const track of localRef.current?.getTracks() ?? []) track.stop();
    localRef.current = null;
    activeConv.current = null;
    setLocalStream(null);
    setPeers({});
    setInCall(false);
    setMicOn(true);
    setCamOn(true);
  }, []);

  const join = useCallback(async () => {
    if (!convId || activeConv.current) return;
    setCallError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        setCamOn(false);
      } catch {
        setCallError("Microphone/camera access was denied — check browser permissions.");
        return;
      }
    }
    localRef.current = stream;
    setLocalStream(stream);
    activeConv.current = convId;
    setInCall(true);
    getAppSocket()?.emit("call:join", { convId });
  }, [convId]);

  const toggleMic = useCallback(() => {
    setMicOn((on) => {
      for (const t of localRef.current?.getAudioTracks() ?? []) t.enabled = !on;
      return !on;
    });
  }, []);
  const toggleCam = useCallback(() => {
    setCamOn((on) => {
      for (const t of localRef.current?.getVideoTracks() ?? []) t.enabled = !on;
      return !on;
    });
  }, []);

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
    counts,
    callError,
    join,
    leave,
    toggleMic,
    toggleCam,
  };
}
