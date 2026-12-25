import { Link } from 'react-router-dom';
import { Cpu, Lock, ShieldAlert, Wrench } from 'lucide-react';
import { APP_CONFIG } from '../config/appConfig';

export function AboutPage() {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 space-y-8">
      <div className="border-b border-[#2a3544] pb-5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <p className="font-medium uppercase tracking-wider text-[#e59a24]">
            About {APP_CONFIG.appName}
          </p>
          <p className="font-mono-num text-[#9aa7b8]">Last updated {APP_CONFIG.lastUpdatedDate}</p>
        </div>
        <h1 className="font-display text-3xl sm:text-4xl font-bold text-[#eef2f6]">
          How {APP_CONFIG.appName} Clips Video Locally in Your Browser
        </h1>
        <p className="text-sm text-[#9aa7b8] leading-relaxed max-w-3xl">
          {APP_CONFIG.entitySentence} It is built for gamers, streamers, and short-form video
          editors who want quick cuts, 9:16 framing, split-screen facecam layouts, subtitles, and
          PNG channel stamps directly in a web browser without creating an account or uploading raw
          captures to remote servers.
        </p>
      </div>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-md border border-[#2a3544] bg-[#151b22] p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#e59a24]">
            <Lock className="w-4 h-4" />
            <span>How It Works in Your Browser</span>
          </div>
          <h2 className="font-display text-xl font-bold text-[#eef2f6]">
            Files stay on your device from load to export
          </h2>
          <p className="text-sm text-[#9aa7b8] leading-relaxed">
            When you pick an MP4, MOV, or WebM recording, {APP_CONFIG.appName} reads it straight from
            local memory using browser APIs. Editing, trimming, aspect cropping, PNG stamp
            compositing, and export encoding run inside a self-hosted single-threaded{' '}
            <code className="font-mono-num text-xs text-[#eef2f6]">@ffmpeg/ffmpeg</code> WebAssembly
            core loaded only when you open the editor. Multi-clip archives are bundled locally with{' '}
            <code className="font-mono-num text-xs text-[#eef2f6]">fflate</code>. Nothing is saved
            to user accounts or cloud storage.
          </p>
        </div>

        <div className="rounded-md border border-[#2a3544] bg-[#151b22] p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#e59a24]">
            <Cpu className="w-4 h-4" />
            <span>Measurable Heuristics</span>
          </div>
          <h2 className="font-display text-xl font-bold text-[#eef2f6]">
            Local audio and motion analysis in Web Workers
          </h2>
          <p className="text-sm text-[#9aa7b8] leading-relaxed">
            Smart Moments extracts 8 kHz mono audio to measure RMS loudness spikes and samples
            192px-wide frames at 3 frames per second to detect motion bursts and scene cuts inside a
            background Web Worker. Smart Follow uses that smoothed path (optionally masking outer
            HUD corners) to generate a single-pass FFmpeg crop expression.{' '}
            {APP_CONFIG.ENABLE_AUTO_CAPTIONS
              ? `Optional on-device Whisper Tiny captions download weights once with consent (~${APP_CONFIG.captions.estimatedModelSizeMB} MB Light CPU default or ~${APP_CONFIG.captions.estimatedGpuModelSizeMB} MB Fast GPU option) and process audio locally.`
              : 'Captions run strictly from manual lines or imported .srt files.'}{' '}
            Segments are ranked by observable loudness, motion, and keyword matches — never fake
            &ldquo;viral scores&rdquo;.
          </p>
        </div>
      </section>

      <section className="rounded-md border border-[#2a3544] bg-[#151b22] p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#e59a24]">
          <Wrench className="w-4 h-4" />
          <span>What {APP_CONFIG.appName} Does</span>
        </div>
        <h2 className="font-display text-xl font-bold text-[#eef2f6]">
          Included clipping, framing, caption, and branding tools
        </h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-sm text-[#9aa7b8] leading-relaxed">
          <li>
            • <strong className="text-[#eef2f6]">Fast Mode Trimming:</strong> Stream-copy (
            <code className="font-mono-num text-xs text-[#eef2f6]">-c copy</code>) slicing for
            original-aspect MP4, MOV, and WebM files without re-encoding.
          </li>
          <li>
            • <strong className="text-[#eef2f6]">Vertical &amp; Feed Presets:</strong> One-click
            9:16, 1:1, 4:5, and 16:9 templates for Shorts, TikTok, Instagram Reels, and Facebook
            Reels, plus 4 built-in Looks.
          </li>
          <li>
            • <strong className="text-[#eef2f6]">Split &amp; Blur Fill Layouts:</strong> Interactive
            Gameplay + Facecam stacked boxes, 100–140% blurred background scaling, and punch-in
            zoom.
          </li>
          <li>
            • <strong className="text-[#eef2f6]">Captions &amp; Subtitles:</strong>{' '}
            {APP_CONFIG.ENABLE_AUTO_CAPTIONS
              ? 'On-device Whisper Tiny transcription, manual line editor, .srt import, 8 burn-in styles, Auto mix, and .srt/.vtt download.'
              : 'Manual line editor, .srt import, 8 burn-in styles, Auto mix, and .srt/.vtt download.'}
          </li>
          <li>
            • <strong className="text-[#eef2f6]">Watermark Maker:</strong> Canvas-based transparent
            PNG handle stamps with outline and drop shadow that transfer directly into the editor.
          </li>
          <li>
            • <strong className="text-[#eef2f6]">GIF &amp; Frame Exports:</strong> Export compact
            animated GIFs, single still PNG thumbnails, or sequential / .ZIP multi-clip bundles.
          </li>
        </ul>
      </section>

      <section className="rounded-md border border-[#39475a] bg-[#151b22] p-6 space-y-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#e59a24]">
          <ShieldAlert className="w-4 h-4" />
          <span>What It Cannot Do &amp; Honest Limitations</span>
        </div>
        <h2 className="font-display text-xl font-bold text-[#eef2f6]">
          Real browser boundaries to know before editing
        </h2>
        <ul className="space-y-2.5 text-sm text-[#9aa7b8] leading-relaxed">
          <li>
            <strong className="text-[#eef2f6]">No social platform downloading:</strong>{' '}
            {APP_CONFIG.appName} has no backend media scraper and cannot download videos from
            YouTube, Instagram, Facebook, TikTok, Twitch, or Kick links. Load local files from your
            device (see our{' '}
            <Link to="/guides/download-your-own-videos" className="text-[#e59a24] underline">
              guide to exporting your own uploads
            </Link>
            ), or paste a direct `.mp4`, `.webm`, or `.mov` URL when the file host explicitly allows
            browser CORS requests.
          </li>
          <li>
            <strong className="text-[#eef2f6]">Not a full multi-track timeline NLE:</strong> There
            is no multi-layer timeline audio mixer, keyframe animation graph, or cloud rendering
            farm. It is designed for rapid highlight cutting and vertical formatting.
          </li>
          <li>
            <strong className="text-[#eef2f6]">32-bit WebAssembly memory ceiling:</strong> Browser
            tabs typically restrict WebAssembly memory to roughly 1–2 GB total. Files larger than{' '}
            {APP_CONFIG.largeFileWarningMB} MB on desktop ({APP_CONFIG.mobileFileWarningMB} MB on
            mobile) or long 4K captures can exhaust memory during re-encoding; pre-cut long captures
            in Fast Mode first.
          </li>
          <li>
            <strong className="text-[#eef2f6]">Single-threaded encoding speed:</strong> To remain
            compatible with standard static hosting and optional ad scripts without strict COOP/COEP
            headers, H.264 exports run single-threaded and are slower than native desktop GPU
            software. Fast Copy (<code className="font-mono-num text-xs text-[#eef2f6]">-c copy</code>
            ) snaps to nearby keyframes and keeps WebM sources as `.webm`.
          </li>
          <li>
            <strong className="text-[#eef2f6]">Browser-dependent APIs:</strong> Face-aware framing
            relies on Chrome/Edge&apos;s experimental{' '}
            <code className="font-mono-num text-xs text-[#eef2f6]">FaceDetector</code> API when
            present and falls back cleanly to motion tracking elsewhere.
          </li>
        </ul>
      </section>

      <section className="rounded-md border border-[#2a3544] bg-[#151b22] p-6 space-y-2.5 text-sm text-[#9aa7b8] leading-relaxed">
        <h2 className="font-display text-xl font-bold text-[#eef2f6]">
          Contact &amp; Site Information
        </h2>
        <p>
          Have a browser compatibility report, codec bug, or template suggestion? Visit the{' '}
          <Link to="/contact" className="text-[#e59a24] underline">
            Contact page
          </Link>
          {APP_CONFIG.contactEmail ? (
            <>
              {' '}
              or email{' '}
              <a
                href={`mailto:${APP_CONFIG.contactEmail}`}
                className="font-mono-num text-[#eef2f6] underline"
              >
                {APP_CONFIG.contactEmail}
              </a>
            </>
          ) : null}
          . You can also review the{' '}
          <Link to="/privacy" className="text-[#e59a24] underline">
            Privacy Policy
          </Link>{' '}
          and{' '}
          <Link to="/terms" className="text-[#e59a24] underline">
            Terms of Use
          </Link>
          .
        </p>
        {APP_CONFIG.operatorName && (
          <p className="text-xs text-[#c2cbd6]">
            Site operator: <span className="text-[#eef2f6] font-medium">{APP_CONFIG.operatorName}</span>
          </p>
        )}
        <p className="text-xs font-mono-num text-[#6c7a8c]">
          Last updated: {APP_CONFIG.lastUpdatedDate}
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3">
        <Link
          to="/editor"
          className="inline-flex items-center justify-center px-5 py-2.5 rounded-md bg-[#e59a24] hover:bg-[#f0ab3c] text-[#0e1217] font-semibold text-sm"
        >
          Open Clip Editor
        </Link>
        <Link
          to="/templates"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-md border border-[#2a3544] bg-[#151b22] hover:border-[#39475a] text-[#eef2f6] text-sm font-medium"
        >
          Browse Templates
        </Link>
        <Link
          to="/guides"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-md border border-[#2a3544] bg-[#151b22] hover:border-[#39475a] text-[#eef2f6] text-sm font-medium"
        >
          Browse Clipping Guides
        </Link>
        <Link
          to="/contact"
          className="inline-flex items-center justify-center px-4 py-2.5 rounded-md border border-[#2a3544] bg-[#151b22] hover:border-[#39475a] text-[#eef2f6] text-sm font-medium"
        >
          Contact
        </Link>
      </div>
    </div>
  );
}
