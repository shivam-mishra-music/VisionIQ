"use client";

import { useRef, useState, type RefObject } from "react";
import type { Segment } from "../src/retrieval";

export function timecode(time: number, fraction = true) {
  const centiseconds = Math.max(0, Math.round(time * 100));
  const minutes = Math.floor(centiseconds / 6000);
  const seconds = Math.floor(centiseconds / 100) % 60;
  const clock = `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return fraction ? `${clock}.${String(centiseconds % 100).padStart(2, "0")}` : clock;
}

type Marker = { hit: Segment; rank: number; active: boolean; activate: () => void };

type PlayerProps = {
  player: RefObject<HTMLVideoElement | null>;
  url?: string;
  title: string;
  pausedForWork: boolean;
  markers: Marker[];
  onMetadata: () => void;
  onTime: () => void;
  onSeek: () => void;
};

export function VideoPlayer({ player, url, title, pausedForWork, markers, onMetadata, onTime, onSeek }: PlayerProps) {
  const surface = useRef<HTMLDivElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [playbackError, setPlaybackError] = useState("");
  const position = duration > 0 ? Math.min(time / duration * 100, 100) : 0;

  function togglePlayback() {
    const video = player.current;
    if (!video || pausedForWork) return;
    setPlaybackError("");
    if (video.paused) void video.play().catch(() => setPlaybackError("Playback could not start."));
    else video.pause();
  }

  return (
    <div className="monitor" ref={surface}>
      <div className="screen">
        {url ? (
          <video
            ref={player}
            src={url}
            preload="auto"
            playsInline
            muted={muted}
            aria-label={title}
            onLoadedMetadata={(event) => {
              const length = event.currentTarget.duration;
              setDuration(Number.isFinite(length) ? length : 0);
              onMetadata();
            }}
            onTimeUpdate={(event) => {
              setTime(event.currentTarget.currentTime);
              onTime();
            }}
            onSeeked={(event) => setTime(event.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onError={() => setPlaybackError("This video could not be played in your browser.")}
          />
        ) : <div className="screen-empty"><span className="film-icon" aria-hidden="true" /><p>Choose a video to preview it.</p></div>}
        {url && !playing && !pausedForWork && !playbackError &&
          <button className="screen-play" type="button" aria-label="Play preview" onClick={togglePlayback}><span className="play-icon" aria-hidden="true" /></button>}
      </div>
      <div className="transport">
        <button className="icon-button transport-play" type="button" aria-label={playing ? "Pause" : "Play"} onClick={togglePlayback} disabled={!url || pausedForWork}>
          <span className={playing ? "pause-icon" : "play-icon"} aria-hidden="true" />
        </button>
        <span className="counter"><span>{timecode(time)}</span><span className="clock-total"> / {timecode(duration)}</span></span>
        <button type="button" className="transport-text" disabled={!url} onClick={() => setMuted(!muted)}>{muted ? "Unmute" : "Mute"}</button>
        <button type="button" className="transport-text" disabled={!url} onClick={() => {
          if (document.fullscreenElement) void document.exitFullscreen?.();
          else void surface.current?.requestFullscreen?.().catch(() => setPlaybackError("Fullscreen is unavailable in this browser."));
        }}>Fullscreen</button>
      </div>
      <div className="timeline" aria-label="Video timeline">
        <div className="timeline-heading"><span>Timeline</span><span>{markers.length ? `${markers.length} marked ${markers.length === 1 ? "interval" : "intervals"}` : "Matches appear here"}</span></div>
        <div className="timeline-track">
          <div className="timeline-marks">
            {duration > 0 && markers.map(({ hit, rank, active, activate }) => (
              <button
                key={rank}
                type="button"
                style={{ left: `${hit.start / duration * 100}%`, width: `${(hit.end - hit.start) / duration * 100}%` }}
                className={active ? "timeline-mark is-active" : "timeline-mark"}
                aria-label={`Play match ${rank}, ${timecode(hit.start)} to ${timecode(hit.end)}`}
                aria-pressed={active}
                title={`${timecode(hit.start)}–${timecode(hit.end)}`}
                onClick={activate}
                disabled={pausedForWork}
              />
            ))}
          </div>
          <div className="scrub-track">
            <div className="playhead" style={{ left: `${position}%` }} aria-hidden="true" />
            <input
              type="range" min="0" max={duration || 1} step="0.01"
              value={duration > 0 ? Math.min(time, duration) : 0}
              aria-label="Seek video" aria-valuetext={timecode(time)}
              disabled={!duration || pausedForWork}
              onChange={(event) => {
                if (!player.current) return;
                onSeek();
                player.current.currentTime = Number(event.target.value);
                setTime(player.current.currentTime);
              }}
            />
          </div>
        </div>
        <div className="timeline-ruler" aria-hidden="true">{[0, .25, .5, .75, 1].map((part) => <span key={part}>{timecode(duration * part, false)}</span>)}</div>
      </div>
      {playbackError && <p className="monitor-message" role="status">{playbackError}</p>}
    </div>
  );
}
