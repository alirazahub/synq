"use client";
import Link from "next/link";
import { Wordmark } from "../../../components/Logo";
import { Sk } from "../../../components/Skeleton";
import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "next/navigation";
import type { Meeting } from "@liveboard/shared";
import { SOCKET_URL } from "../../../lib/socket";
import { authHeaders } from "../../../lib/auth";
import { useAuth } from "../../../hooks/useAuth";
import { useCall } from "../../../hooks/useCall";
import { CallPanel } from "../../../components/CallPanel";
import { ThemeToggle } from "../../../components/ThemeToggle";
import { colorForId, initials } from "../../../lib/format";
import { Check, Link2, Mic, MicOff, Video, VideoOff } from "lucide-react";

type Stage = "loading" | "missing" | "lobby" | "in" | "left";

export default function MeetRoomPage() {
  const params = useParams<{ code: string }>();
  const code = (params?.code ?? "").toLowerCase();
  const { account, loading } = useAuth();
  const call = useCall(code || null);

  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const [participants, setParticipants] = useState(0);
  const [stage, setStage] = useState<Stage>("loading");
  const [copied, setCopied] = useState(false);
  /** Pre-join device choices — carried into the call. */
  const [lobbyMic, setLobbyMic] = useState(true);
  const [lobbyCam, setLobbyCam] = useState(true);
  const [noCamera, setNoCamera] = useState(false);
  const previewRef = useRef<HTMLVideoElement>(null);
  const previewStream = useRef<MediaStream | null>(null);
  const lobbyCamRef = useRef(true);
  lobbyCamRef.current = lobbyCam;

  /* Look the meeting up; 404 means a bad/expired code. */
  useEffect(() => {
    if (!account || !code) return;
    fetch(`${SOCKET_URL}/api/meetings/${code}`, { headers: authHeaders() })
      .then(async (r) => {
        const d = (await r.json()) as { meeting?: Meeting; participants?: number };
        if (!r.ok || !d.meeting) {
          setStage("missing");
          return;
        }
        setMeeting(d.meeting);
        setParticipants(d.participants ?? 0);
        setStage((s) => (s === "loading" ? "lobby" : s));
      })
      .catch(() => setStage("missing"));
  }, [account, code]);

  /* Camera preview in the lobby, released as soon as we join or leave. */
  const stopPreview = useCallback(() => {
    for (const t of previewStream.current?.getTracks() ?? []) t.stop();
    previewStream.current = null;
  }, []);

  useEffect(() => {
    if (stage !== "lobby") return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: true })
      .then((stream) => {
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        previewStream.current = stream;
        for (const t of stream.getVideoTracks()) t.enabled = lobbyCamRef.current;
        if (previewRef.current) previewRef.current.srcObject = stream;
      })
      .catch(() => {
        // no camera / permission denied — show the avatar instead
        if (!cancelled) {
          setNoCamera(true);
          setLobbyCam(false);
        }
      });
    return () => {
      cancelled = true;
      stopPreview();
    };
  }, [stage, stopPreview]);

  /* The camera toggle pauses the preview track (light stays off). */
  useEffect(() => {
    for (const t of previewStream.current?.getVideoTracks() ?? []) t.enabled = lobbyCam;
  }, [lobbyCam]);

  const joinNow = async () => {
    stopPreview();
    await call.join(lobbyMic, lobbyCam);
    setStage("in");
  };

  const leave = () => {
    call.leave();
    setStage("left");
  };

  const copyLink = () => {
    void navigator.clipboard.writeText(`${window.location.origin}/meet/${code}`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  if (!loading && !account) {
    return (
      <div className="home">
        <header className="topbar">
          <Link href="/" className="wordmark">
            <Wordmark />
          </Link>
          <ThemeToggle />
        </header>
        <main className="auth-main">
          <div className="panel auth-panel">
            <h2>Sign in to join this meeting</h2>
            <p className="muted-note">You need a Synq account to join.</p>
            <Link
              className="btn-primary"
              style={{ textAlign: "center", marginTop: 16 }}
              href={`/login?next=/meet/${code}`}
            >
              Sign in
            </Link>
          </div>
        </main>
      </div>
    );
  }

  if (!account || stage === "loading") {
    return (
      <div className="meet-room">
        <div className="sk-lobby" aria-busy="true" aria-label="Loading meeting">
          <Sk h={280} style={{ borderRadius: 16 }} />
          <div className="sk-lobby-side">
            <Sk w="70%" h={20} />
            <Sk w="45%" h={12} />
            <Sk h={44} style={{ borderRadius: 10, marginTop: 12 }} />
          </div>
        </div>
      </div>
    );
  }

  if (stage === "missing") {
    return (
      <div className="meet-room">
        <div className="meet-room-card">
          <h2>Meeting not found</h2>
          <p className="muted-note">
            The code <code>{code}</code> doesn't match an active meeting — it may have expired.
          </p>
          <Link className="btn-primary" href="/meet">
            Back to Meet
          </Link>
        </div>
      </div>
    );
  }

  if (stage === "left") {
    return (
      <div className="meet-room">
        <div className="meet-room-card">
          <h2>You left the meeting</h2>
          <p className="muted-note">{meeting?.title}</p>
          <div className="meet-room-card-actions">
            <button className="btn-primary" onClick={() => setStage("lobby")}>
              Rejoin
            </button>
            <Link className="btn-secondary" href="/meet">
              Back to Meet
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (stage === "lobby") {
    return (
      <div className="meet-room">
        <div className="meet-lobby">
          <div className="meet-preview">
            <video ref={previewRef} autoPlay playsInline muted className={lobbyCam ? "" : "cam-off"} />
            {!lobbyCam && (
              <div className="call-avatar-fill">
                <span className="call-avatar" style={{ background: colorForId(account.id) }}>
                  {initials(account.name)}
                </span>
                <span className="call-avatar-name">
                  {noCamera ? "No camera detected" : "Camera is off"}
                </span>
              </div>
            )}
            <div className="meet-preview-controls">
              <button
                className={lobbyMic ? "call-btn" : "call-btn off"}
                onClick={() => setLobbyMic((v) => !v)}
                title={lobbyMic ? "Join with microphone muted" : "Join with microphone on"}
                aria-label={lobbyMic ? "Turn microphone off" : "Turn microphone on"}
              >
                {lobbyMic ? <Mic size={18} /> : <MicOff size={18} />}
              </button>
              <button
                className={lobbyCam ? "call-btn" : "call-btn off"}
                onClick={() => setLobbyCam((v) => !v)}
                disabled={noCamera}
                title={lobbyCam ? "Join with camera off" : "Join with camera on"}
                aria-label={lobbyCam ? "Turn camera off" : "Turn camera on"}
              >
                {lobbyCam ? <Video size={18} /> : <VideoOff size={18} />}
              </button>
            </div>
            <span className="meet-preview-label">
              {lobbyMic ? "Mic on" : "Mic muted"} · {lobbyCam ? "Camera on" : "Camera off"}
            </span>
          </div>
          <div className="meet-lobby-side">
            <h2>{meeting?.title ?? "Meeting"}</h2>
            <p className="muted-note">
              Code: <code>{code}</code>
            </p>
            <p className="muted-note">
              {participants === 0
                ? "No one else is here yet."
                : `${participants} ${participants === 1 ? "person is" : "people are"} already in.`}
            </p>
            <button className="btn-primary meet-join-btn" onClick={joinNow}>
              Join now
            </button>
            <button className="btn-secondary" onClick={copyLink}>
              {copied ? <Check size={15} /> : <Link2 size={15} />} {copied ? "Copied" : "Copy invite link"}
            </button>
            <Link className="meet-back" href="/meet">
              ← Back to Meet
            </Link>
            {call.callError && <p className="form-error">{call.callError}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="meet-room in-call">
      {call.callError && <p className="form-error" style={{ padding: "0 20px" }}>{call.callError}</p>}
      <CallPanel
        localStream={call.localStream}
        peers={call.peers}
        micOn={call.micOn}
        camOn={call.camOn}
        screenOn={call.screenOn}
        handUp={call.handUp}
        selfId={account.id}
        selfName={account.name}
        roomLabel={meeting?.title ? `${meeting.title} · ${code}` : code}
        onToggleMic={call.toggleMic}
        onToggleCam={call.toggleCam}
        onToggleScreen={() => void call.toggleScreen()}
        onToggleHand={call.toggleHand}
        onInvite={copyLink}
        copied={copied}
        onLeave={leave}
      />
    </div>
  );
}
