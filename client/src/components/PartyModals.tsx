import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Disc3,
  Gift,
  ImageOff,
  Moon,
  Music,
  Pause,
  Play,
  Power,
  Radio,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Sun,
  Trash2,
  Tv,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DJ_TRACKS,
  GIFT_MESSAGE_MAX_LENGTH,
  TV_MEDIA_ITEMS,
  getTvMediaById,
  giftSendPayloadSchema,
  type DjAction,
  type DjState,
  type GiftOpenedEvent,
  type GiftSummary,
  type LightingMode,
  type TvAction,
  type TvState,
} from '@shared/index.ts';
import type { AudioSettings } from '../game/AudioEngine.ts';

function formatElapsed(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface DjModalProps {
  djState: DjState;
  nearDj: boolean;
  localPlayerId?: string | null;
  audioSettings: AudioSettings;
  djProximityPercent?: number;
  autoplayBlocked: boolean;
  audioError?: string | null;
  getPlaybackProgress?: () => { elapsedMs: number; durationMs: number; ratio: number };
  onControl: (action: DjAction, trackId?: string, lightingMode?: LightingMode) => void;
  onUploadLocalTrack?: (file: File) => void;
  onClearLocalTrack?: () => void;
  onUpdateAudioSettings: (partial: Partial<AudioSettings>) => void;
  onUnlockAudio: () => void;
  onClose: () => void;
}

const VISUALIZER_BAR_HEIGHTS = [38, 72, 54, 92, 64, 86, 48, 78, 58, 96];

export function DjModal({
  djState,
  nearDj,
  localPlayerId = null,
  audioSettings,
  djProximityPercent = 100,
  autoplayBlocked,
  audioError = null,
  getPlaybackProgress,
  onControl,
  onUploadLocalTrack,
  onClearLocalTrack,
  onUpdateAudioSettings,
  onUnlockAudio,
  onClose,
}: DjModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [progress, setProgress] = useState<{ elapsedMs: number; durationMs: number; ratio: number }>({
    elapsedMs: djState.pausedPositionMs,
    durationMs: 16_000,
    ratio: 0,
  });

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !onUploadLocalTrack) return;
    onUploadLocalTrack(file);
  };

  useEffect(() => {
    const compute = () => {
      if (getPlaybackProgress) {
        return getPlaybackProgress();
      }
      const track = DJ_TRACKS[djState.trackIndex] ?? DJ_TRACKS[0];
      const dur = Math.max(1000, track?.durationMs ?? 15_000);
      const elapsed =
        !djState.isPlaying || djState.startedAtServerTime === null
          ? djState.pausedPositionMs
          : Math.max(0, djState.pausedPositionMs + Math.max(0, Date.now() - djState.startedAtServerTime));
      const wrapped = elapsed % dur;
      return { elapsedMs: wrapped, durationMs: dur, ratio: wrapped / dur };
    };
    setProgress(compute());
    if (!djState.isPlaying) return;
    const id = window.setInterval(() => setProgress(compute()), 250);
    return () => window.clearInterval(id);
  }, [djState, getPlaybackProgress]);

  const currentTrack =
    (djState.trackId ? DJ_TRACKS.find((t) => t.id === djState.trackId) : undefined) ??
    DJ_TRACKS[djState.trackIndex] ??
    DJ_TRACKS[0];
  const customTrack = djState.customTrack ?? null;
  const isCustomHost = Boolean(customTrack && localPlayerId && customTrack.hostPlayerId === localPlayerId);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="DJ Booth controls"
      data-testid="dj-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#8f6142] bg-[#241610] p-4 text-[#f7ede2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#4ea89b]/80 bg-[#1f4d48] text-[#8ef0df] transition-shadow ${
                djState.isPlaying ? 'shadow-[0_0_16px_rgba(78,168,155,0.55)]' : ''
              }`}
            >
              <Disc3 className={`h-5 w-5 ${djState.isPlaying ? 'animate-spin' : ''}`} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold text-[#ffe3a1]">DJ Booth</h2>
                <span className="rounded bg-[#3b261a] px-1.5 py-0.5 font-mono text-[10px] text-[#e0c7a8] tabular-nums">
                  {customTrack
                    ? 'LIVE'
                    : currentTrack
                      ? `${currentTrack.index + 1}/${DJ_TRACKS.length}`
                      : '0/0'}
                </span>
              </div>
              <p key={customTrack?.id ?? currentTrack?.id} className="truncate text-xs text-[#e8d5c2] transition-opacity">
                {customTrack
                  ? customTrack.title
                  : currentTrack
                    ? currentTrack.title
                    : 'No tracks available'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close DJ controls"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#5a3b29] bg-[#311f16] text-[#d6beaa] hover:border-[#c89854] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Lightweight Android-safe visualizer + playback progress */}
        <div className="mb-3 rounded-lg border border-[#40291d] bg-[#1a100c] p-3">
          <div className="mb-2 flex h-9 items-end justify-center gap-1.5" aria-hidden="true">
            {VISUALIZER_BAR_HEIGHTS.map((peak, idx) => (
              <span
                key={idx}
                className={`w-2 rounded-t transition-all duration-300 ${
                  djState.isPlaying
                    ? 'bg-gradient-to-t from-[#4ea89b] via-[#f2c14e] to-[#ff8fab] animate-pulse'
                    : 'bg-[#4d3529]'
                }`}
                style={{
                  height: djState.isPlaying ? `${peak}%` : '22%',
                  animationDelay: `${idx * 90}ms`,
                  animationDuration: `${Math.max(450, Math.round(60000 / Math.max(80, currentTrack?.bpm ?? 120)))}ms`,
                }}
              />
            ))}
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#36231a]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#4ea89b] to-[#f2c14e] transition-[width] duration-200"
              style={{ width: `${Math.round(progress.ratio * 100)}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-between font-mono text-[10px] text-[#bfa692] tabular-nums">
            <span>{djState.isPlaying ? 'PLAYING' : 'PAUSED'}</span>
            <span>
              {formatElapsed(progress.elapsedMs)} / {formatElapsed(progress.durationMs)}
            </span>
          </div>
        </div>

        {autoplayBlocked && (
          <button
            type="button"
            onClick={onUnlockAudio}
            data-testid="btn-enable-audio"
            className="mb-3 flex w-full items-center justify-center gap-2 rounded-lg border border-[#f2c14e] bg-[#5c3918] px-3 py-2 text-xs font-semibold text-[#ffe8ad] hover:bg-[#70461e]"
          >
            <Music className="h-4 w-4" aria-hidden="true" />
            <span>Tap to enable party audio</span>
          </button>
        )}

        {audioError && (
          <div
            role="alert"
            className="mb-3 flex items-center justify-between gap-2 rounded-lg border border-[#d9584f]/80 bg-[#421e1a] px-3 py-2 text-xs text-[#ffd7d2]"
          >
            <span className="min-w-0 truncate">{audioError}</span>
            {nearDj && (
              <button
                type="button"
                onClick={() => onControl('next')}
                className="shrink-0 rounded border border-[#f2c14e]/80 bg-[#5c3918] px-2 py-1 text-[10px] font-semibold text-[#ffe8ad]"
              >
                Skip
              </button>
            )}
          </div>
        )}

        {/* Playback controls: Prev / Play-Pause / Next */}
        <div className="mb-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            disabled={!nearDj}
            data-testid="btn-dj-prev"
            onClick={() => onControl('prev')}
            className="flex h-11 items-center justify-center gap-1 rounded-lg border border-[#c89854]/80 bg-[#4f331d] text-xs font-semibold text-[#ffe7be] transition-colors hover:bg-[#664226] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <SkipBack className="h-4 w-4" aria-hidden="true" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            disabled={!nearDj}
            data-testid={djState.isPlaying ? 'btn-dj-pause' : 'btn-dj-play'}
            onClick={() => onControl(djState.isPlaying ? 'pause' : 'play')}
            className="flex h-11 items-center justify-center gap-1.5 rounded-lg border border-[#4ea89b]/85 bg-[#1f5953] text-xs font-semibold text-[#e6fffb] transition-colors hover:bg-[#287068] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {djState.isPlaying ? (
              <>
                <Pause className="h-4 w-4" aria-hidden="true" />
                <span>Pause</span>
              </>
            ) : (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Play</span>
              </>
            )}
          </button>
          <button
            type="button"
            disabled={!nearDj}
            data-testid="btn-dj-next"
            onClick={() => onControl('next')}
            className="flex h-11 items-center justify-center gap-1 rounded-lg border border-[#c89854]/80 bg-[#4f331d] text-xs font-semibold text-[#ffe7be] transition-colors hover:bg-[#664226] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span>Next</span>
            <SkipForward className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Play directly from your device (zero server storage — live WebRTC P2P) */}
        <div className="mb-3 rounded-lg border border-[#4ea89b]/50 bg-[#142322] p-2.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            data-testid="input-dj-local-file"
            onChange={handleFileChange}
            className="hidden"
          />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#b8fff2]">
                <Radio
                  className={`h-3.5 w-3.5 shrink-0 ${customTrack && djState.isPlaying ? 'animate-pulse text-[#5ef0d6]' : 'text-[#7fd4c7]'}`}
                  aria-hidden="true"
                />
                <span className="truncate">Play From Your Device</span>
              </div>
              <p className="mt-0.5 text-[10px] leading-snug text-[#94bdb6]">
                {customTrack
                  ? isCustomHost
                    ? `Streaming "${customTrack.title}" live from your device.`
                    : `Live from ${customTrack.hostPlayerName}'s device — not stored online.`
                  : 'Stream any audio file live from your device. Never stored on the server.'}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {customTrack && nearDj && onClearLocalTrack && (
                <button
                  type="button"
                  data-testid="btn-dj-clear-local"
                  onClick={onClearLocalTrack}
                  title="Stop device track"
                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#c86a62]/80 bg-[#47201d] text-[#ffd4cf] hover:bg-[#5c2925]"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
              <button
                type="button"
                disabled={!nearDj || !onUploadLocalTrack}
                data-testid="btn-dj-upload-local"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#4ea89b]/90 bg-[#1e5c54] px-2.5 text-[11px] font-semibold text-[#eafffb] transition-colors hover:bg-[#27786e] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{customTrack && isCustomHost ? 'Change' : 'Upload Song'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Room Lighting Switch: Normal / Party Mode / Natural Only */}
        <div className="mb-3 rounded-lg border border-[#4a3225] bg-[#1a110d] p-2.5">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-[#f1dcc3]">Room Lighting</span>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#bfa692]">
              {djState.lightingMode === 'party'
                ? 'Party Mode'
                : djState.lightingMode === 'natural'
                  ? 'Natural Only'
                  : 'Room On'}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              disabled={!nearDj}
              data-testid="btn-lighting-normal"
              onClick={() => onControl('set_lighting', undefined, 'normal')}
              className={`flex h-10 items-center justify-center gap-1 rounded-md border text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                djState.lightingMode === 'normal'
                  ? 'border-[#ffe082] bg-[#5e411a] text-[#fff4cc]'
                  : 'border-[#40291d] bg-[#241610] text-[#cbb5a2] hover:border-[#8f6142]'
              }`}
            >
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Room</span>
            </button>
            <button
              type="button"
              disabled={!nearDj}
              data-testid="btn-lighting-party"
              onClick={() => onControl('set_lighting', undefined, 'party')}
              className={`flex h-10 items-center justify-center gap-1 rounded-md border text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                djState.lightingMode === 'party'
                  ? 'border-[#f08cff] bg-[#4c205e] text-[#fde8ff] shadow-[0_0_12px_rgba(214,78,255,0.4)]'
                  : 'border-[#40291d] bg-[#241610] text-[#cbb5a2] hover:border-[#a05cb8]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Party</span>
            </button>
            <button
              type="button"
              disabled={!nearDj}
              data-testid="btn-lighting-natural"
              onClick={() => onControl('set_lighting', undefined, 'natural')}
              className={`flex h-10 items-center justify-center gap-1 rounded-md border text-[11px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                djState.lightingMode === 'natural'
                  ? 'border-[#8fbaff] bg-[#1e3152] text-[#e8f1ff] shadow-[0_0_12px_rgba(110,165,255,0.35)]'
                  : 'border-[#40291d] bg-[#241610] text-[#cbb5a2] hover:border-[#5b82ba]'
              }`}
            >
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Natural</span>
            </button>
          </div>
          <p className="mt-1.5 text-[10px] leading-snug text-[#a99280]">
            {djState.lightingMode === 'party'
              ? 'Indoor lights off — disco spotlights, fire, candles & moonlight.'
              : djState.lightingMode === 'natural'
                ? 'Party lights off — only fireplace, candlelight & moonlight from windows.'
                : 'Warm indoor lamps and fairy lights on.'}
          </p>
        </div>

        {/* Scrollable track list with direct track selection */}
        <ul className="mb-3 max-h-40 space-y-1.5 overflow-y-auto pr-0.5" aria-label="Party playlist">
          {DJ_TRACKS.map((track) => {
            const selected = !customTrack && currentTrack?.id === track.id;
            return (
              <li key={track.id}>
                <button
                  type="button"
                  disabled={!nearDj}
                  onClick={() => onControl('select', track.id)}
                  className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors disabled:cursor-not-allowed ${
                    selected
                      ? 'border-[#f2c14e]/85 bg-[#3f271a] text-[#fff4dd]'
                      : 'border-[#40291d] bg-[#1c120d] text-[#c7ae99] hover:border-[#785138]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="font-mono text-[10px] text-[#9c826f] tabular-nums">
                      {String(track.index + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{track.title}</div>
                      <div className="text-[10px] text-[#a68c79]">
                        {track.source === 'audio' ? track.artist : `${track.artist} · ${track.bpm} BPM`}
                      </div>
                    </div>
                  </div>
                  {selected && (
                    <span className="ml-2 shrink-0 rounded bg-[#5c3b1e] px-1.5 py-0.5 text-[10px] font-semibold text-[#ffe19c]">
                      {djState.isPlaying ? 'LIVE' : 'CUE'}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>

        {!nearDj && (
          <p className="mb-3 rounded-md border border-[#4b3122] bg-[#1b110c] px-3 py-2 text-xs text-[#c7ae99]">
            Walk over to the DJ Corner (upper-left) to switch tracks for everyone. Volume controls always work.
          </p>
        )}

        {/* Independent audio volume settings */}
        <div className="space-y-2.5 border-t border-[#40291d] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[#e6d2bf]">Your Audio</span>
            <button
              type="button"
              data-testid="btn-audio-mute"
              onClick={() => onUpdateAudioSettings({ muted: !audioSettings.muted })}
              className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium ${
                audioSettings.muted
                  ? 'border-[#d9584f] bg-[#4a221d] text-[#ffd4cf]'
                  : 'border-[#5a3b29] bg-[#311f16] text-[#e8d5c2]'
              }`}
            >
              {audioSettings.muted ? (
                <>
                  <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Muted</span>
                </>
              ) : (
                <>
                  <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Sound On</span>
                </>
              )}
            </button>
          </div>

          <label className="block text-xs text-[#cbb5a2]">
            <div className="mb-1 flex justify-between">
              <span>Music Volume</span>
              <span className="font-mono tabular-nums">
                {Math.round(audioSettings.musicVolume * 100)}%
                <span className="ml-1.5 text-[11px] text-[#9e8776]">
                  · DJ distance {djProximityPercent}%
                </span>
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(audioSettings.musicVolume * 100)}
              onChange={(e) => onUpdateAudioSettings({ musicVolume: Number(e.target.value) / 100 })}
              className="h-2 w-full accent-[#f2c14e]"
            />
          </label>

          <label className="block text-xs text-[#cbb5a2]">
            <div className="mb-1 flex justify-between">
              <span>Effects Volume</span>
              <span className="font-mono tabular-nums">{Math.round(audioSettings.sfxVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(audioSettings.sfxVolume * 100)}
              onChange={(e) => onUpdateAudioSettings({ sfxVolume: Number(e.target.value) / 100 })}
              className="h-2 w-full accent-[#4ea89b]"
            />
          </label>
        </div>
      </div>
    </div>
  );
}

interface TvModalProps {
  tvState: TvState;
  nearTv: boolean;
  onControl: (action: TvAction, imageId?: string) => void;
  onClose: () => void;
}

export function TvModal({ tvState, nearTv, onControl, onClose }: TvModalProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const currentMedia = tvState.currentImageId ? getTvMediaById(tvState.currentImageId) : undefined;
  const totalImages = TV_MEDIA_ITEMS.length;

  useEffect(() => {
    setImgFailed(false);
  }, [currentMedia?.url, tvState.isOn]);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-3 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Shared TV controls"
      data-testid="tv-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[#5d8fc2]/80 bg-[#1a1820] p-4 text-[#edf3fa]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#7bb2e8]/70 bg-[#1f3b57] text-[#a7d4ff]">
              <Tv className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-sm font-bold text-[#cfe7ff]">Shared TV</h2>
                <span
                  className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                    tvState.isOn ? 'bg-[#1e4f34] text-[#98f5b8]' : 'bg-[#3d2224] text-[#f5b0b6]'
                  }`}
                >
                  {tvState.isOn ? 'ON' : 'OFF'}
                </span>
              </div>
              <p className="truncate text-xs text-[#9cb1c7]">
                {totalImages > 0 && currentMedia
                  ? `${currentMedia.title} · ${tvState.currentIndex + 1}/${totalImages}`
                  : 'No photos in TV library yet'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close TV controls"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#3a4a5e] bg-[#242c38] text-[#b9cde0] hover:border-[#8cc5ff] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Live aspect-ratio preserving TV preview frame */}
        <div className="relative mb-3 flex aspect-video w-full items-center justify-center overflow-hidden rounded-lg border-2 border-[#2f3b4d] bg-[#0d1016]">
          {!tvState.isOn ? (
            <div className="flex flex-col items-center gap-1.5 text-center text-[#5c6b7e]">
              <Power className="h-7 w-7 opacity-60" aria-hidden="true" />
              <span className="font-mono text-xs uppercase tracking-wider">Screen Off</span>
            </div>
          ) : !currentMedia ? (
            <div className="px-4 text-center">
              <ImageOff className="mx-auto mb-2 h-7 w-7 text-[#7bb2e8]/70" aria-hidden="true" />
              <div className="font-display text-xs text-[#cfe7ff]">No Pictures Uploaded</div>
              <p className="mt-1 text-[11px] text-[#93a8bf]">
                Add PNG, JPG, WebP, or GIF files to <code className="text-[#ffe28a]">client/public/assets/media/tv/</code> and rebuild.
              </p>
            </div>
          ) : imgFailed ? (
            <div className="px-4 text-center text-[#f5b0b6]">
              <ImageOff className="mx-auto mb-2 h-7 w-7" aria-hidden="true" />
              <div className="text-xs font-semibold">Could not load this image</div>
              <p className="mt-1 text-[11px] opacity-80">Try switching to the next photo.</p>
            </div>
          ) : (
            <img
              key={currentMedia.id}
              src={currentMedia.url}
              alt={currentMedia.title}
              onError={() => setImgFailed(true)}
              className="h-full w-full object-contain transition-opacity duration-300"
            />
          )}
        </div>

        {/* Power + Navigation Controls */}
        <div className="grid grid-cols-4 gap-2">
          <button
            type="button"
            disabled={!nearTv}
            data-testid="btn-tv-power"
            onClick={() => onControl('toggle_power')}
            className={`flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg border text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              tvState.isOn
                ? 'border-[#d9584f]/80 bg-[#4d2421] text-[#ffd4cf] hover:bg-[#662f2b]'
                : 'border-[#5ce082]/80 bg-[#1e4d34] text-[#caffda] hover:bg-[#276644]'
            }`}
          >
            <Power className="h-4 w-4" aria-hidden="true" />
            <span>{tvState.isOn ? 'Off' : 'On'}</span>
          </button>
          <button
            type="button"
            disabled={!nearTv || totalImages === 0}
            data-testid="btn-tv-prev"
            onClick={() => onControl('prev')}
            className="flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg border border-[#5d8fc2]/75 bg-[#233a54] text-[10px] font-semibold text-[#e6f2ff] hover:bg-[#2d4c6e] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            <span>Prev</span>
          </button>
          <button
            type="button"
            disabled={!nearTv || totalImages === 0}
            data-testid="btn-tv-random"
            onClick={() => onControl('random')}
            className="flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg border border-[#c89854]/80 bg-[#4a321c] text-[10px] font-semibold text-[#ffe8bd] hover:bg-[#614225] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
            <span>Random</span>
          </button>
          <button
            type="button"
            disabled={!nearTv || totalImages === 0}
            data-testid="btn-tv-next"
            onClick={() => onControl('next')}
            className="flex h-11 flex-col items-center justify-center gap-0.5 rounded-lg border border-[#5d8fc2]/75 bg-[#233a54] text-[10px] font-semibold text-[#e6f2ff] hover:bg-[#2d4c6e] disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
            <span>Next</span>
          </button>
        </div>

        {!nearTv && (
          <p className="mt-3 rounded-md border border-[#324152] bg-[#141921] px-3 py-2 text-xs text-[#9cb1c7]">
            Walk closer to the TV in the West Social Lounge to change the screen for everyone.
          </p>
        )}
      </div>
    </div>
  );
}

interface GiftComposeModalProps {
  onSend: (message: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
}

export function GiftComposeModal({ onSend, onClose }: GiftComposeModalProps) {
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const parsed = giftSendPayloadSchema.safeParse({ message });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Please enter a valid birthday wish.');
      return;
    }
    setSubmitting(true);
    const res = await onSend(parsed.data.message);
    setSubmitting(false);
    if (res.ok) {
      onClose();
    } else {
      setError(res.message);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Send a birthday gift"
      data-testid="gift-compose-modal"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rpg-panel w-full max-w-md rounded-xl border border-[#b07ab8] bg-[#24161a] p-5 text-[#f7ede2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e3a84f]/70 bg-[#5e2f66] text-[#ffe19c]">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#ffe3a1]">Leave a Gift</h2>
              <p className="text-xs text-[#ccb2ca]">Only the Birthday Boy can open it</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gift form"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#5e3a61] bg-[#362038] text-[#e0c6e3] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <label className="block text-xs font-medium text-[#ebd8eb]">
          Birthday Message
          <textarea
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              if (error) setError(null);
            }}
            maxLength={GIFT_MESSAGE_MAX_LENGTH}
            rows={4}
            placeholder="Write a warm wish for the Birthday Boy..."
            data-testid="gift-message-input"
            className="mt-1.5 w-full resize-none rounded-lg border border-[#6e4673] bg-[#1a1014] p-3 text-sm text-[#fff3fa] placeholder:text-[#8f728f] focus:border-[#f2c14e] focus:outline-none"
          />
        </label>

        <div className="mt-1.5 flex items-center justify-between text-xs text-[#bfa1bf]">
          <span className="text-[#f59c9c]">{error ?? ''}</span>
          <span className="font-mono tabular-nums">
            {message.length}/{GIFT_MESSAGE_MAX_LENGTH}
          </span>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-lg border border-[#5e3a61] bg-[#2e1c24] px-4 text-xs font-medium text-[#e0c6e3]"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || message.trim().length === 0}
            data-testid="btn-send-gift"
            className="flex h-10 items-center gap-1.5 rounded-lg border border-[#ffe082]/90 bg-[#8d4394] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#a652ad] disabled:opacity-45"
          >
            <Gift className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Wrapping...' : 'Send Gift'}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

interface GiftInboxModalProps {
  gifts: GiftSummary[];
  onOpenGift: (giftId: string) => Promise<{ ok: true } | { ok: false; message: string }>;
  onClose: () => void;
}

export function GiftInboxModal({ gifts, onOpenGift, onClose }: GiftInboxModalProps) {
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleOpen = async (giftId: string) => {
    setError(null);
    setOpeningId(giftId);
    const res = await onOpenGift(giftId);
    setOpeningId(null);
    if (!res.ok) setError(res.message);
  };

  const unopened = gifts.filter((g) => !g.opened);
  const opened = gifts.filter((g) => g.opened);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Birthday gifts inbox"
      data-testid="gift-inbox-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel flex max-h-[85dvh] w-full max-w-md flex-col rounded-xl border border-[#e3a84f] bg-[#241610] p-5 text-[#f7ede2]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#ffe082]/70 bg-[#5e2f66] text-[#ffe19c]">
              <Gift className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2 className="font-display text-sm font-bold text-[#ffe3a1]">Your Gifts</h2>
              <p className="text-xs text-[#bfa692]">
                {unopened.length} unopened · {opened.length} opened
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close gifts"
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#5a3b29] bg-[#311f16] text-[#d6beaa] hover:text-white"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {error && (
          <p className="mb-2 rounded-md border border-[#a35547] bg-[#3f221d] px-3 py-2 text-xs text-[#ffd7d0]">
            {error}
          </p>
        )}

        <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
          {gifts.length === 0 && (
            <p className="py-6 text-center text-xs text-[#bfa692]">
              No gifts on the table yet. Ask your friends to visit the Gift Corner!
            </p>
          )}

          {unopened.map((gift) => (
            <div
              key={gift.id}
              data-testid={`gift-row-${gift.id}`}
              className="flex items-center justify-between gap-3 rounded-lg border border-[#e3a84f]/70 bg-[#35202b] p-3"
            >
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#fff1d6]">
                  From {gift.senderName}
                </div>
                <div className="text-xs text-[#d6b6c9]">Wrapped gift — tap to unwrap</div>
              </div>
              <button
                type="button"
                disabled={openingId === gift.id}
                data-testid={`btn-open-gift-${gift.id}`}
                onClick={() => void handleOpen(gift.id)}
                className="shrink-0 rounded-lg border border-[#ffe082] bg-[#8f4496] px-3 py-2 text-xs font-semibold text-white hover:bg-[#a652ad] disabled:opacity-50"
              >
                {openingId === gift.id ? 'Opening...' : 'Open'}
              </button>
            </div>
          ))}

          {opened.map((gift) => (
            <div
              key={gift.id}
              data-testid={`gift-opened-${gift.id}`}
              className="rounded-lg border border-[#4b3122] bg-[#1b120d] p-3"
            >
              <div className="mb-1 flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#f6d992]">From {gift.senderName}</span>
                <span className="text-[#9e8776]">Opened</span>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-[#f7ede2]">
                {gift.message ?? ''}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function GiftRevealModal({
  event,
  onClose,
}: {
  event: GiftOpenedEvent;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Gift revealed"
      data-testid="gift-reveal-modal"
      onClick={onClose}
    >
      <div
        className="rpg-panel w-full max-w-sm rounded-xl border-2 border-[#f2c14e] bg-[#2a191c] p-6 text-center text-[#fff5e6]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full border border-[#ffe082] bg-[#7a3f7d]">
          <Sparkles className="h-6 w-6 text-[#ffe082]" aria-hidden="true" />
        </div>
        <h2 className="font-display text-sm font-bold text-[#ffe3a1]">
          Gift from {event.gift.senderName}
        </h2>
        <p
          data-testid="gift-reveal-message"
          className="mt-3 rounded-lg border border-[#5e3a4b] bg-[#1b1012] p-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-[#fff5eb]"
        >
          {event.gift.message}
        </p>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 h-10 rounded-lg border border-[#ffe082] bg-[#8f4496] px-6 text-xs font-semibold text-white hover:bg-[#a652ad]"
        >
          Awesome!
        </button>
      </div>
    </div>
  );
}
