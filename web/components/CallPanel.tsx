"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Hand,
  Link2,
  Maximize,
  Mic,
  MicOff,
  Minimize,
  PhoneOff,
  Pin,
  PinOff,
  ScreenShare,
  ScreenShareOff,
  Users,
  Video as VideoIcon,
  VideoOff,
  X,
} from "lucide-react";
import type { RemotePeer } from "../hooks/useCall";
import { colorForId, initials } from "../lib/format";

interface TileData {
  id: string;
  name: string;
  you: boolean;
  stream: MediaStream | null;
  muted: boolean;
  micOff: boolean;
  camOff: boolean;
  presenting: boolean;
  handUp: boolean;
}

function TileVideo({ stream, muted, className }: { stream: MediaStream | null; muted: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function Tile({
  t,
  big,
  isPinned,
  onPin,
}: {
  t: TileData;
  big?: boolean;
  isPinned: boolean;
  onPin: (id: string | null) => void;
}) {
  // Camera off (and not presenting): keep the <video> mounted so remote
  // audio keeps playing, but cover it with the person's avatar.
  const showAvatar = t.camOff && !t.presenting;
  return (
    <div
      className={`gm-tile${big ? " big" : ""}${t.presenting ? " presenting" : ""}`}
      onClick={() => onPin(isPinned ? null : t.id)}
      title={isPinned ? "Unpin" : "Pin to the main screen"}
    >
      {t.stream ? (
        <TileVideo stream={t.stream} muted={t.muted} className={showAvatar ? "cam-off" : ""} />
      ) : (
        <div className="gm-connecting">connecting…</div>
      )}
      {t.stream && showAvatar && (
        <div className="gm-avatar-fill">
          <span className="gm-avatar" style={{ background: colorForId(t.id) }}>
            {initials(t.name)}
          </span>
        </div>
      )}
      {t.handUp && (
        <span className="gm-hand-badge" title={`${t.you ? "You" : t.name} raised a hand`}>
          <Hand size={13} />
        </span>
      )}
      <span className="gm-tile-label">
        {t.micOff && <MicOff size={11} />}
        {t.you ? "You" : t.name}
        {t.presenting && <em className="gm-present-tag">Presenting</em>}
      </span>
      <button
        className={`gm-pin-btn${isPinned ? " on" : ""}`}
        onClick={(e) => {
          e.stopPropagation();
          onPin(isPinned ? null : t.id);
        }}
        aria-label={isPinned ? "Unpin" : "Pin to the main screen"}
      >
        {isPinned ? <PinOff size={14} /> : <Pin size={14} />}
      </button>
    </div>
  );
}

export function CallPanel({
  localStream,
  peers,
  micOn,
  camOn,
  screenOn,
  handUp,
  selfId,
  selfName,
  roomLabel,
  onToggleMic,
  onToggleCam,
  onToggleScreen,
  onToggleHand,
  onInvite,
  copied,
  onLeave,
}: {
  localStream: MediaStream | null;
  peers: RemotePeer[];
  micOn: boolean;
  camOn: boolean;
  screenOn: boolean;
  handUp: boolean;
  selfId: string;
  selfName: string;
  /** shown bottom-left, e.g. the meeting code */
  roomLabel: string;
  onToggleMic: () => void;
  onToggleCam: () => void;
  onToggleScreen: () => void;
  onToggleHand: () => void;
  onInvite: () => void;
  copied: boolean;
  onLeave: () => void;
}) {
  const [pinned, setPinned] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [clock, setClock] = useState("");
  const [isFs, setIsFs] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const tick = () =>
      setClock(new Date().toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }));
    tick();
    const id = setInterval(tick, 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onChange = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void rootRef.current?.requestFullscreen();
  };

  const tiles = useMemo<TileData[]>(
    () => [
      {
        id: selfId,
        name: selfName,
        you: true,
        stream: localStream,
        muted: true,
        micOff: !micOn,
        camOff: !camOn,
        presenting: screenOn,
        handUp,
      },
      ...peers.map((p) => ({
        id: p.id,
        name: p.name,
        you: false,
        stream: p.stream,
        muted: false,
        micOff: p.micOn === false,
        camOff: p.camOn === false,
        presenting: p.screenOn === true,
        handUp: p.handUp === true,
      })),
    ],
    [selfId, selfName, localStream, micOn, camOn, screenOn, handUp, peers]
  );

  // The big screen: a manual pin wins; otherwise whoever is presenting.
  const pinValid = pinned !== null && tiles.some((t) => t.id === pinned);
  const spotlightId = pinValid ? pinned : (tiles.find((t) => t.presenting)?.id ?? null);
  const spotlight = tiles.find((t) => t.id === spotlightId) ?? null;
  const rest = spotlight ? tiles.filter((t) => t.id !== spotlight.id) : tiles;
  const raisedCount = tiles.filter((t) => t.handUp).length;

  return (
    <div className="gm-root" ref={rootRef}>
      <div className="gm-body">
        <div className="gm-stage">
          {spotlight ? (
            <div className="gm-spot-layout">
              <div className="gm-spot-main">
                <Tile t={spotlight} big isPinned={pinValid && spotlight.id === pinned} onPin={setPinned} />
              </div>
              {rest.length > 0 && (
                <div className="gm-strip">
                  {rest.map((t) => (
                    <Tile key={t.id} t={t} isPinned={false} onPin={setPinned} />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="gm-grid" data-count={Math.min(tiles.length, 9)}>
              {tiles.map((t) => (
                <Tile key={t.id} t={t} isPinned={false} onPin={setPinned} />
              ))}
              {peers.length === 0 && (
                <div className="gm-tile gm-waiting">
                  <p>Waiting for others to join…</p>
                  <button className="gm-chip-btn" onClick={onInvite}>
                    {copied ? <Check size={14} /> : <Link2 size={14} />}
                    {copied ? "Link copied" : "Copy invite link"}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {panelOpen && (
          <aside className="gm-panel">
            <div className="gm-panel-head">
              <strong>People ({tiles.length})</strong>
              <button className="gm-panel-close" onClick={() => setPanelOpen(false)} aria-label="Close people panel">
                <X size={16} />
              </button>
            </div>
            <button className="gm-chip-btn wide" onClick={onInvite}>
              {copied ? <Check size={14} /> : <Link2 size={14} />}
              {copied ? "Link copied" : "Copy invite link"}
            </button>
            <ul className="gm-people">
              {tiles.map((t) => (
                <li key={t.id}>
                  <span className="gm-people-avatar" style={{ background: colorForId(t.id) }}>
                    {initials(t.name)}
                  </span>
                  <span className="gm-people-name">
                    {t.you ? `${t.name} (you)` : t.name}
                    {t.presenting && <em className="gm-present-tag">Presenting</em>}
                  </span>
                  <span className="gm-people-ind">
                    {t.handUp && <Hand size={14} className="hand" />}
                    {t.micOff ? <MicOff size={14} /> : <Mic size={14} className="dim" />}
                    {t.camOff ? <VideoOff size={14} /> : <VideoIcon size={14} className="dim" />}
                  </span>
                </li>
              ))}
            </ul>
          </aside>
        )}
      </div>

      <div className="gm-bar">
        <div className="gm-bar-left">
          <span>{clock}</span>
          <span className="gm-bar-sep" />
          <span className="gm-bar-code">{roomLabel}</span>
        </div>
        <div className="gm-bar-center">
          <button
            className={micOn ? "gm-ctl" : "gm-ctl off"}
            onClick={onToggleMic}
            title={micOn ? "Turn off microphone" : "Turn on microphone"}
            aria-label={micOn ? "Turn off microphone" : "Turn on microphone"}
          >
            {micOn ? <Mic size={19} /> : <MicOff size={19} />}
          </button>
          <button
            className={camOn ? "gm-ctl" : "gm-ctl off"}
            onClick={onToggleCam}
            title={camOn ? "Turn off camera" : "Turn on camera"}
            aria-label={camOn ? "Turn off camera" : "Turn on camera"}
          >
            {camOn ? <VideoIcon size={19} /> : <VideoOff size={19} />}
          </button>
          <button
            className={screenOn ? "gm-ctl active" : "gm-ctl"}
            onClick={onToggleScreen}
            title={screenOn ? "Stop presenting" : "Present your screen"}
            aria-label={screenOn ? "Stop presenting" : "Present your screen"}
          >
            {screenOn ? <ScreenShareOff size={19} /> : <ScreenShare size={19} />}
          </button>
          <button
            className={handUp ? "gm-ctl active" : "gm-ctl"}
            onClick={onToggleHand}
            title={handUp ? "Lower your hand" : "Raise your hand"}
            aria-label={handUp ? "Lower your hand" : "Raise your hand"}
          >
            <Hand size={19} />
          </button>
          <button
            className="gm-ctl hangup"
            onClick={onLeave}
            title="Leave the meeting"
            aria-label="Leave the meeting"
          >
            <PhoneOff size={19} />
          </button>
        </div>
        <div className="gm-bar-right">
          <button
            className={panelOpen ? "gm-ctl ghost active" : "gm-ctl ghost"}
            onClick={() => setPanelOpen((v) => !v)}
            title="People"
            aria-label="People"
          >
            <Users size={19} />
            <span className="gm-count">{tiles.length}</span>
            {raisedCount > 0 && (
              <span className="gm-hand-count" title={`${raisedCount} raised hand(s)`}>
                <Hand size={11} /> {raisedCount}
              </span>
            )}
          </button>
          <button
            className="gm-ctl ghost"
            onClick={toggleFullscreen}
            title={isFs ? "Exit full screen" : "Full screen"}
            aria-label={isFs ? "Exit full screen" : "Full screen"}
          >
            {isFs ? <Minimize size={19} /> : <Maximize size={19} />}
          </button>
        </div>
      </div>
    </div>
  );
}
