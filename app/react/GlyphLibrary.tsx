
export function HeaderGlyph({name}:{name:string}){
  return <svg className="ui-icon" aria-hidden="true" viewBox="0 0 24 24"><use href={"#glyph-"+name}/></svg>;
}

export function GlyphLibrary(){
  return (
<svg className="icon-library" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>
  <symbol id="glyph-pointer" viewBox="0 0 24 24"><path fill="currentColor" strokeWidth="1.2" d="M5 3.5 20 12l-6.8 1.2 3.1 6-3 1.5-3.2-6.2-4.2 4.7Z"/></symbol>
  <symbol id="glyph-select" viewBox="0 0 24 24"><path d="M3 7V3h4m4 0h2m4 0h4v4m0 4v2m0 4v4h-4m-4 0h-2m-4 0H3v-4m0-4v-2"/><path d="m8 12 3 3 5-6"/></symbol>
  <symbol id="glyph-interactions" viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="6"/><circle cx="15" cy="12" r="3" fill="currentColor"/></symbol>
  <symbol id="glyph-keyboard" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1M9 15.5h6"/></symbol>
  <symbol id="glyph-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></symbol>
  <symbol id="glyph-more" viewBox="0 0 24 24" fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></symbol>
  <symbol id="glyph-people" viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.4"/><path d="M2.5 19.5V18a6.5 5 0 0 1 13 0v1.5M16 4.8a3.4 3.4 0 0 1 0 6.4m2 2.4q3.5 1.1 3.5 5.7"/></symbol>
  <symbol id="glyph-file" viewBox="0 0 24 24"><path d="M3 7a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></symbol>
  <symbol id="glyph-history" viewBox="0 0 24 24"><path d="M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2"/></symbol>
  <symbol id="glyph-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h4m2 3h4"/></symbol>
  <symbol id="glyph-upload" viewBox="0 0 24 24"><path d="M12 16V3m-4 4 4-4 4 4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></symbol>
  <symbol id="glyph-import" viewBox="0 0 24 24"><path d="M12 3v13m-4-4 4 4 4-4M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/></symbol>
  <symbol id="glyph-chevron" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></symbol>
  <symbol id="glyph-fit" viewBox="0 0 24 24"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></symbol>
  <symbol id="glyph-zen" viewBox="0 0 24 24"><path d="M3 8V5a2 2 0 0 1 2-2h3m8 0h3a2 2 0 0 1 2 2v3m0 8v3a2 2 0 0 1-2 2h-3m-8 0H5a2 2 0 0 1-2-2v-3"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="glyph-fullscreen" viewBox="0 0 24 24"><path d="M14 4h6v6m0-6-6.5 6.5M10 20H4v-6m0 6 6.5-6.5"/></symbol>
  <symbol id="glyph-exit-fullscreen" viewBox="0 0 24 24"><path d="M20 10h-6V4m0 6 6.5-6.5M4 14h6v6m0-6-6.5 6.5"/></symbol>
  <symbol id="glyph-locate" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2"/><path d="M12 1v5m0 12v5M1 12h5m12 0h5"/></symbol>
  <symbol id="glyph-proportion" viewBox="0 0 24 24"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 1 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 1 0 7 7L12 19"/></symbol>
  <symbol id="glyph-settings" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="m10 3-.7 2.5-2 1.2-2.5-.7-2 3.4 1.9 1.8v2.4l-1.9 1.8 2 3.4 2.5-.7 2 1.2.7 2.7h4l.7-2.7 2-1.2 2.5.7 2-3.4-1.9-1.8v-2.4l1.9-1.8-2-3.4-2.5.7-2-1.2L14 3z"/></symbol>
  <symbol id="glyph-save" viewBox="0 0 24 24"><path d="M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6"/></symbol>
  <symbol id="glyph-layers" viewBox="0 0 24 24"><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></symbol>
  <symbol id="glyph-visibility" viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></symbol>
  <symbol id="glyph-component" viewBox="0 0 24 24"><path d="m12 2 4 4-4 4-4-4Zm0 12 4 4-4 4-4-4ZM6 8l4 4-4 4-4-4Zm12 0 4 4-4 4-4-4Z"/></symbol>
  <symbol id="glyph-sliders" viewBox="0 0 24 24"><path d="M4 6h6m4 0h6M4 12h12m4 0h0M4 18h3m4 0h9M10 3v6m6 0v6m-9 0v6"/></symbol>
  <symbol id="glyph-close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
  <symbol id="glyph-sparkles" viewBox="0 0 24 24"><path d="M10 3c0 5-2 7-7 7 5 0 7 2 7 7 0-5 2-7 7-7-5 0-7-2-7-7Zm8 10c0 3-1 4-4 4 3 0 4 1 4 4 0-3 1-4 4-4-3 0-4-1-4-4ZM19 3v4m-2-2h4"/></symbol>
  <symbol id="glyph-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></symbol>
  <symbol id="glyph-moon" viewBox="0 0 24 24"><path d="M20 14.2A8.4 8.4 0 0 1 9.8 4 8.5 8.5 0 1 0 20 14.2Z"/></symbol>
  <symbol id="glyph-megaphone" viewBox="0 0 24 24"><path d="M8 8 17 4v14l-9-4H5a3 3 0 0 1 0-6Zm0 0v6m-3 0 1.5 6h3L8 14"/><path stroke="var(--focus)" d="M20 8l1-1m-1 4h2m-2 3 1 1"/></symbol>
  <symbol id="glyph-code" viewBox="0 0 24 24"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/></symbol>
  <symbol id="glyph-display" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/></symbol>
  <symbol id="glyph-menu" viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h16"/></symbol>
  <symbol id="glyph-undo" viewBox="0 0 24 24"><path d="M9 6 4 11l5 5M4 11h10a5 5 0 0 1 5 5v2"/></symbol>
  <symbol id="glyph-redo" viewBox="0 0 24 24"><path d="m15 6 5 5-5 5m5-5H10a5 5 0 0 0-5 5v2"/></symbol>
  <symbol id="glyph-shapes" viewBox="0 0 24 24"><rect x="2.8" y="4.2" width="11.2" height="10" rx="2.1"/><path className="glyph-surface" d="m15.8 9 6.5 6.4-6.5 6.2-6.5-6.2Z"/></symbol>
  <symbol id="glyph-sticky" viewBox="0 0 24 24"><path className="glyph-surface" d="M4.4 3.7h15.1a1 1 0 0 1 1 1v9.6l-6.8 6.2H4.4a1 1 0 0 1-1-1V4.7a1 1 0 0 1 1-1Z"/><path d="M13.6 20.1v-5a1 1 0 0 1 1-1h5.5"/></symbol>
  <symbol id="glyph-connect" viewBox="0 0 24 24"><path d="M5 17h2c5 0 5-10 10-10h2"/><circle cx="5" cy="17" r="2.7" fill="currentColor" stroke="none"/><circle cx="19" cy="7" r="2.7" fill="currentColor" stroke="none"/></symbol>
  <symbol id="glyph-mind" viewBox="0 0 24 24"><path d="M6 12h2c4 0 3-6 8-6M8 12c4 0 3 6 8 6"/><circle cx="5" cy="12" r="3.1" fill="currentColor" stroke="none"/><rect x="15" y="3.6" width="6.5" height="4.8" rx="2"/><rect x="15" y="15.6" width="6.5" height="4.8" rx="2"/></symbol>
  <symbol id="glyph-text" viewBox="0 0 24 24"><path d="M5 7V4h14v3M12 4v16M9 20h6"/></symbol>
  <symbol id="glyph-document" viewBox="0 0 24 24"><path d="M5.2 3.2h9l4.8 4.9v12.7H5.2Z"/><path className="glyph-surface" d="M13.6 3.5v5.3h5.1"/><path d="M8.5 12.3h7.2m-7.2 4h5.2"/></symbol>
  <symbol id="glyph-note" viewBox="0 0 24 24"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 3v-3.3A2 2 0 0 1 3 16V6a2 2 0 0 1 2-2Z"/><path d="M7 9h10m-10 4h7"/></symbol>
  <symbol id="glyph-table" viewBox="0 0 24 24"><path className="glyph-surface" d="M3 9V6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v3Z"/><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18m-12 0v11m6-11v11"/></symbol>
  <symbol id="glyph-section" viewBox="0 0 24 24"><rect className="glyph-surface" x="3" y="4" width="18" height="16" rx="2"/><path d="M3 11h18M7 7.5h6"/></symbol>
  <symbol id="glyph-path" viewBox="0 0 24 24"><path d="M4 17c0-6 4-11 10-11h5"/><path className="glyph-surface" d="M2 15h4v4H2zm15-11h4v4h-4Z"/><path d="M4 17V9"/><circle cx="4" cy="8.5" r="1"/></symbol>
  <symbol id="glyph-image" viewBox="0 0 24 24"><rect x="2.8" y="4.4" width="18.4" height="15.2" rx="2.6"/><path className="glyph-surface" d="m3.3 17 5.3-5.2 4.2 4.2 3-3.1 5.1 5.3c-.4.9-1.3 1.4-2.3 1.4H5c-.9 0-1.6-.8-1.7-2.6Z"/><circle className="glyph-solid" cx="15.6" cy="8.6" r="1.2" stroke="none"/></symbol>
  <symbol id="glyph-snap" viewBox="0 0 24 24"><path d="M4 5v14m4-10h10v6H8zM3 3h2m-2 18h2"/></symbol>
  <symbol id="glyph-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
  <symbol id="glyph-window-maximize" viewBox="0 0 24 24"><rect x="5" y="5" width="14" height="14" rx="1"/></symbol>
  <symbol id="glyph-window-restore" viewBox="0 0 24 24"><path d="M9 8V4h11v11h-4"/><rect x="5" y="8" width="11" height="11" rx="1"/></symbol>
  <symbol id="glyph-plus" viewBox="0 0 24 24"><path d="M5 12h14m-7-7v14"/></symbol>
  <symbol id="glyph-rect" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"/></symbol>
  <symbol id="glyph-diamond" viewBox="0 0 24 24"><path d="m12 2 10 10-10 10L2 12Z"/></symbol>
  <symbol id="glyph-triangle" viewBox="0 0 24 24"><path d="m12 3 10 17H2Z"/></symbol>
  <symbol id="glyph-line" viewBox="0 0 24 24"><path d="m4 19 16-14"/></symbol>
  <symbol id="glyph-arrow" viewBox="0 0 24 24"><path d="M4 20 19 5M9 5h10v10"/></symbol>
  <symbol id="glyph-child" viewBox="0 0 24 24"><path d="M4 5h6v5H4zM7 10v6h6M17 12v8m-4-4h8"/></symbol>
  <symbol id="glyph-sibling" viewBox="0 0 24 24"><path d="M4 4h6v5H4zm0 11h6v5H4zm13-4v8m-4-4h8"/></symbol>
  <symbol id="glyph-edit" viewBox="0 0 24 24"><path d="m4 16-1 5 5-1L20 8l-4-4Z"/></symbol>
  <symbol id="glyph-ink-pen" viewBox="0 0 24 24"><path d="m3.3 20.7 1.3-5.4L16.3 3.6a1.7 1.7 0 0 1 2.4 0l1.7 1.7a1.7 1.7 0 0 1 0 2.4L8.7 19.4Z"/><path d="m14.4 5.5 4.1 4.1m-14 5.9 3.8 3.8"/><path d="m3.7 20.3 2.3-.5-1.8-1.8Z" fill="currentColor" stroke="none"/></symbol>
  <symbol id="glyph-marker" viewBox="0 0 24 24"><path d="M7 10V5l9-3v8" fill="#f2d344" stroke="currentColor"/><path d="M5.5 21v-7L8 10h8l2.5 4v7"/><path d="M6 15h12" opacity=".6"/></symbol>
  <symbol id="glyph-ink-eraser" viewBox="0 0 24 24"><rect x="5" y="3" width="14" height="18" rx="3" fill="#e6a0a5" stroke="currentColor"/><path d="M5 9h14" stroke="currentColor"/><path d="M7.5 6h8" stroke="#fff" opacity=".8"/></symbol>
  <symbol id="glyph-ink-stroke" viewBox="0 0 24 24"><path d="M2.5 15.5c4-10 6.5-10 8.4-4.4s4.6 6.5 10.6-4"/></symbol>
  <symbol id="glyph-fold" viewBox="0 0 24 24"><path d="M5 7h14M5 17h14m-9-8 2 3 2-3m-4 6 2-3 2 3"/></symbol>
  <symbol id="glyph-check" viewBox="0 0 24 24"><path d="m4 12 5 5L20 6"/></symbol>
  <symbol id="glyph-properties" viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16"/></symbol>
  <symbol id="glyph-ratio" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9v6m0 0h6m-6 0 10-6"/></symbol>
  <symbol id="glyph-shadow" viewBox="0 0 24 24"><rect x="3" y="3" width="14" height="14" rx="3"/><path d="M8 20h9a3 3 0 0 0 3-3V8"/></symbol>
  <symbol id="glyph-rotate" viewBox="0 0 24 24"><path d="M21 4v6h-6M21 10a9 9 0 1 0-2.6 8.5"/></symbol>
  <symbol id="glyph-copy" viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V7a3 3 0 0 0-3-3H7a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h1"/></symbol>
  <symbol id="glyph-cut" viewBox="0 0 24 24"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.3 8 20 20M8.3 16 20 4"/></symbol>
  <symbol id="glyph-paste" viewBox="0 0 24 24"><rect x="8" y="3" width="8" height="4" rx="1.5"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2M8 12h8m-8 4h5"/></symbol>
  <symbol id="glyph-duplicate" viewBox="0 0 24 24"><use href="#glyph-copy"/><path d="M11 14h6m-3-3v6"/></symbol>
  <symbol id="glyph-delete" viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15m-8 4v7m4-7v7"/></symbol>
  <symbol id="glyph-select-all" viewBox="0 0 24 24"><path d="M3 7V3h4m4 0h2m4 0h4v4m0 4v2m0 4v4h-4m-4 0h-2m-4 0H3v-4m0-4v-2"/><rect x="8" y="8" width="8" height="8" rx="1"/></symbol>
  <symbol id="glyph-copy-board-markdown" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5.5 15V9l3 4 3-4v6m5-6v6m-2-2 2 2 2-2"/></symbol>
  <symbol id="glyph-front" viewBox="0 0 24 24"><path d="M4 4h16M7 13l5-5 5 5m-5-5v12"/></symbol>
  <symbol id="glyph-back" viewBox="0 0 24 24"><path d="M4 20h16M7 11l5 5 5-5m-5 5V4"/></symbol>
  <symbol id="glyph-forward" viewBox="0 0 24 24"><path d="M6 11l6-6 6 6m-6-6v14"/></symbol>
  <symbol id="glyph-backward" viewBox="0 0 24 24"><path d="m6 13 6 6 6-6m-6 6V5"/></symbol>
  <symbol id="glyph-left" viewBox="0 0 24 24"><path d="M4 3v18M8 5h12v5H8zM8 14h8v5H8z"/></symbol>
  <symbol id="glyph-center" viewBox="0 0 24 24"><path d="M12 2v3m0 5v4m0 5v3M3 5h18v5H3zM7 14h10v5H7z"/></symbol>
  <symbol id="glyph-right" viewBox="0 0 24 24"><path d="M20 3v18M4 5h12v5H4zM8 14h8v5H8z"/></symbol>
  <symbol id="glyph-topic-align-left" viewBox="0 0 24 24"><path d="M3 5h18M3 10h12M3 15h18M3 20h9"/></symbol>
  <symbol id="glyph-topic-align-center" viewBox="0 0 24 24"><path d="M3 5h18M6 10h12M3 15h18M7 20h10"/></symbol>
  <symbol id="glyph-topic-align-right" viewBox="0 0 24 24"><path d="M3 5h18M9 10h12M3 15h18M12 20h9"/></symbol>
  <symbol id="glyph-top" viewBox="0 0 24 24"><path d="M3 4h18M5 8h5v12H5zM14 8h5v8h-5z"/></symbol>
  <symbol id="glyph-middle" viewBox="0 0 24 24"><path d="M2 12h3m5 0h4m5 0h3M5 3h5v18H5zM14 7h5v10h-5z"/></symbol>
  <symbol id="glyph-bottom" viewBox="0 0 24 24"><path d="M3 20h18M5 4h5v12H5zM14 8h5v8h-5z"/></symbol>
  <symbol id="glyph-distribute-x" viewBox="0 0 24 24"><path d="M3 4v16m18-16v16M10 5h4v14h-4zM6 12h1m10 0h1"/></symbol>
  <symbol id="glyph-distribute-y" viewBox="0 0 24 24"><path d="M4 3h16M4 21h16M5 10h14v4H5zM12 6v1m0 10v1"/></symbol>
  <symbol id="glyph-same-width" viewBox="0 0 24 24"><path d="M4 3v18M20 3v18M7 6h10v4H7zM7 14h10v4H7z"/></symbol>
  <symbol id="glyph-same-height" viewBox="0 0 24 24"><path d="M3 4h18M3 20h18M6 7h4v10H6zM14 7h4v10h-4z"/></symbol>
  <symbol id="glyph-same-size" viewBox="0 0 24 24"><path d="M3 3h12v5H8v7H3zM9 9h12v12H9zM12 13h6m-6 4h6"/></symbol>
  <symbol id="glyph-stack-x" viewBox="0 0 24 24"><path d="M2 4h20M2 8h4v11H2zM10 8h4v11h-4zM18 8h4v11h-4z"/></symbol>
  <symbol id="glyph-stack-y" viewBox="0 0 24 24"><path d="M4 2v20M8 2h11v4H8zM8 10h11v4H8zM8 18h11v4H8z"/></symbol>
  <symbol id="glyph-lock" viewBox="0 0 24 24"><rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 5v2"/></symbol>
  <symbol id="glyph-unlock" viewBox="0 0 24 24"><rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8-1m-4 9v2"/></symbol>
  <symbol id="glyph-unlock-all" viewBox="0 0 24 24"><use href="#glyph-unlock"/></symbol>
  <symbol id="glyph-enter" viewBox="0 0 24 24"><path d="M11 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-8M3 12h12m-5-5 5 5-5 5"/></symbol>
  <symbol id="glyph-leave" viewBox="0 0 24 24"><path d="M11 4h8a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-8M3 12h12M8 7l-5 5 5 5"/></symbol>
  <symbol id="glyph-group" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3"/><path d="M7 7h6v6H7zm4 6v4h6v-6h-4"/></symbol>
  <symbol id="glyph-ungroup" viewBox="0 0 24 24"><path d="M3 3h7v7H3zm11 11h7v7h-7zM15 4h5v5m-5 0 5-5M9 20H4v-5m0 5 5-5"/></symbol>
  <symbol id="glyph-wrap-section" viewBox="0 0 24 24"><use href="#glyph-section"/></symbol>
  <symbol id="glyph-curve" viewBox="0 0 24 24"><path d="M3 18c8 0 3-12 12-12h6m-18 9v6m15-18v6"/></symbol>
  <symbol id="glyph-insert" viewBox="0 0 24 24"><path d="m3 18 10-10m2-4v8m-4-4h8"/><rect x="2" y="16" width="5" height="5" rx="1"/></symbol>
  <symbol id="glyph-loop" viewBox="0 0 24 24"><path d="m5 18 7-13 7 13Z"/><circle cx="5" cy="18" r="2"/></symbol>
  <symbol id="glyph-point" viewBox="0 0 24 24"><path d="m3 17 8-9 10 5"/><rect x="9" y="6" width="4" height="4" rx="1"/></symbol>
  <symbol id="glyph-hand" viewBox="0 0 24 24"><path d="M7 12V8a1.5 1.5 0 0 1 3 0V5a1.5 1.5 0 0 1 3 0v5-4a1.5 1.5 0 0 1 3 0v5-2a1.5 1.5 0 0 1 3 0v5a7 7 0 0 1-12 5l-3-4c-1-2 1-3 2-2l2 1"/></symbol>
  <symbol id="glyph-drop" viewBox="0 0 24 24"><path d="M12 3c-1 4-7 7-7 12a7 7 0 0 0 14 0c0-5-6-8-7-12Z"/></symbol>
  <symbol id="glyph-width" viewBox="0 0 24 24"><path d="M3 7h18M3 12h18m-18 5h18" strokeWidth="2"/><path d="M3 18h18"/></symbol>
</defs></svg>
  );
}
