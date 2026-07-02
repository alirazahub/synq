"use client";
import { useEffect, useRef } from "react";
import type { RemotePeer } from "../hooks/useCall";

function Video({
  stream,
  muted,
  label,
  you,
  micOff,
  camOff,
}: {
  stream: MediaStream | null;
  muted: boolean;
  label: string;
  you?: boolean;
  micOff?: boolean;
  camOff?: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return (
    <div className="call-tile">
      {stream ? (
        <video ref={ref} autoPlay playsInline muted={muted} />
      ) : (
        <div className="call-connecting">connecting…</div>
      )}
      <span className="call-label">
        {label}
        {you && <em className="you-tag">You</em>}
        {micOff && <span aria-label="muted"> 🔇</span>}
        {camOff && <span aria-label="camera off"> 📷✕</span>}
      </span>
    </div>
  );
}

export function CallPanel({
  localStream,
  peers,
  micOn,
  camOn,
  onToggleMic,
  onToggleCam,
  onLeave,
}: {
  localStream: MediaStream | null;
  peers: RemotePeer[];
  micOn: boolean;
  camOn: boolean;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onLeave: () => void;
}) {
  return (
    <div className="call-panel">
      <div className="call-topline">
        <span className="rec-dot" aria-hidden />
        In call · {peers.length + 1} participant{peers.length === 0 ? "" : "s"}
      </div>
      <div className="call-grid">
        <Video stream={localStream} muted label="" you micOff={!micOn} camOff={!camOn} />
        {peers.map((p) => (
          <Video key={p.id} stream={p.stream} muted={false} label={p.name} />
        ))}
        {peers.length === 0 && (
          <div className="call-tile call-waiting">
            <p>Waiting for others to join…</p>
          </div>
        )}
      </div>
      <div className="call-controls">
        <button
          className={micOn ? "call-btn" : "call-btn off"}
          onClick={onToggleMic}
          title={micOn ? "Mute microphone" : "Unmute microphone"}
        >
          {micOn ? "🎤" : "🔇"}
        </button>
        <button
          className={camOn ? "call-btn" : "call-btn off"}
          onClick={onToggleCam}
          title={camOn ? "Turn camera off" : "Turn camera on"}
        >
          {camOn ? "📹" : "📷"}
        </button>
        <button className="call-btn hangup" onClick={onLeave} title="Leave call">
          End
        </button>
      </div>
    </div>
  );
}
