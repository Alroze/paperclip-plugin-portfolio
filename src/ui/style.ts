/** Styles for the plugin's pages. Host theme variables only, so light and dark both work. */
export const css = `
.pov{display:grid;gap:16px;font-size:13px;min-width:0;max-width:1240px;padding:4px;color:var(--foreground)}.pov *{box-sizing:border-box}
.pov h2{font-size:20px;margin:0}.pov h3{font-size:14px;font-weight:600;margin:0}.pov p{margin:0}.pov .muted{color:var(--muted-foreground)}.pov .hint{color:var(--muted-foreground);font-size:12px}
.pov button,.pov select,.pov input{font:inherit}
.pov .tabs{display:flex;gap:2px;border-bottom:1px solid var(--border);overflow-x:auto}.pov .tab{appearance:none;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--muted-foreground);padding:8px 12px;cursor:pointer;white-space:nowrap;font-weight:500}.pov .tab:hover{color:var(--foreground)}.pov .tab[aria-selected=true]{color:var(--foreground);border-bottom-color:var(--primary);font-weight:600}.pov :focus-visible{outline:2px solid var(--ring,#2563eb);outline-offset:2px}
.pov a{color:inherit}.pov a.lnk{text-decoration:underline;text-underline-offset:2px}
.pov .card{border:1px solid var(--border);border-radius:10px;padding:14px 16px;display:grid;gap:10px;min-width:0}
.pov .row{display:flex;flex-wrap:wrap;gap:8px 12px;align-items:center}.pov .spread{justify-content:space-between}
.pov .btn{padding:5px 11px;min-height:30px;border:1px solid var(--border);border-radius:6px;background:transparent;color:var(--foreground);cursor:pointer}
.pov .btn:hover:not(:disabled){background:var(--accent)}.pov .btn:disabled{opacity:.5;cursor:not-allowed}.pov .btn.small{padding:2px 8px;min-height:24px}
.pov input[type=text],.pov select{padding:4px 7px;min-height:30px;border:1px solid var(--border);border-radius:6px;background:var(--background);color:var(--foreground);max-width:100%;min-width:0}
.pov .scroll{overflow-x:auto;max-width:100%}.pov table{border-collapse:collapse;width:100%}
.pov th,.pov td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--border);vertical-align:middle}
.pov th{font-weight:600;color:var(--muted-foreground);white-space:nowrap}.pov td.num,.pov th.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.pov .banner{border:1px solid var(--border);border-left-width:4px;border-radius:6px;padding:10px 12px;display:grid;gap:4px}
.pov .banner.error{border-left-color:var(--destructive)}.pov .banner.info{border-left-color:#2563eb}.pov .banner.warn{border-left-color:#d28e05}
.pov .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.pov .stats{display:grid;grid-template-columns:repeat(auto-fill,minmax(138px,1fr));gap:10px;margin:0;padding:0;list-style:none}
.pov .stat{border:1px solid var(--border);border-radius:8px;padding:10px 12px;display:grid;gap:2px;align-content:start}
.pov .stat .n{font-size:22px;font-weight:600;line-height:1.1;font-variant-numeric:tabular-nums}.pov .stat .l{color:var(--muted-foreground);font-size:12px}.pov .stat .s{font-size:11px;color:var(--muted-foreground)}
.pov .tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--border)}
.pov .tabs button{border:0;border-bottom:2px solid transparent;background:transparent;color:var(--muted-foreground);padding:7px 12px;cursor:pointer;font-weight:500}
.pov .tabs button[aria-selected=true]{color:var(--foreground);border-bottom-color:var(--primary)}
.pov .pill{display:inline-block;border:1px solid var(--border);border-radius:999px;padding:0 8px;font-size:11px;line-height:18px;white-space:nowrap}
.pov .pill.critical,.pov .pill.high{border-color:var(--destructive);color:var(--destructive)}
.pov .bar{height:8px;border-radius:4px;background:var(--accent);overflow:hidden;min-width:70px}.pov .bar>span{display:block;height:100%;background:var(--series-3)}
.pov .risk{margin:0;padding:0;list-style:none;display:grid;gap:4px}.pov .risk li{display:flex;flex-wrap:wrap;gap:2px 10px;padding:3px 0;border-bottom:1px solid var(--border)}
.pov .kids{margin:0;padding:6px 0 6px 18px;list-style:none;display:grid;gap:4px}.pov .kids li{display:flex;flex-wrap:wrap;gap:2px 10px}
.pov .xbtn{border:0;background:transparent;cursor:pointer;color:var(--foreground);padding:2px 6px;min-width:24px;min-height:24px}
.pov .chart text{fill:var(--muted-foreground);font-size:11px}.pov .chart .grid{stroke:var(--border);stroke-width:1}
.pov .legend{display:flex;flex-wrap:wrap;gap:6px 14px;margin:0;padding:0;list-style:none;font-size:12px}.pov .legend li{display:flex;align-items:center;gap:6px}.pov .sw{width:10px;height:10px;border-radius:2px;display:inline-block}
.pov .cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:16px}
.pov{--series-1:#257de0;--series-2:#f47230;--series-3:#00b894}
.dark .pov,[data-theme=dark] .pov{--series-1:#338ced;--series-2:#e76624;--series-3:#00a888}
`;
