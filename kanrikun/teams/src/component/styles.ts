// 画面のスタイル。すべて .kr の内側に限定し、SharePoint のページには影響させない。
// 幅はタブの大きさに合わせるため、画面幅ではなくコンテナー幅で切り替える。
export const styles: string = `
.kr{--bg:#fff;--panel:#fff;--soft:#f3f7fa;--line:#dfe6ec;--text:#17293a;--sub:#526577;--accent:#056b57;--accent-soft:#e0f4ed;
--bar:#0b8f78;--track:#e7ecf0;--red:#b3261e;--red-soft:#fde8e6;--amber:#7a4b00;--amber-soft:#fff0cc;--blue:#1f4eb0;--blue-soft:#e3ecfd;
--gray-soft:#eceff3;--on-accent:#fff;--row:18px;--gap:22px;
container-type:inline-size;background:var(--bg);color:var(--text);color-scheme:light;
font-family:"Segoe UI","Yu Gothic UI","Hiragino Sans","Noto Sans JP",Meiryo,sans-serif;font-size:15px;line-height:1.5}
.kr[data-theme=compact]{--row:7px;--gap:12px;font-size:14px}
.kr[data-theme=dark]{--bg:#111c26;--panel:#182632;--soft:#1f303e;--line:#33475a;--text:#e8eff5;--sub:#a9bac9;--accent:#5fd3b5;--accent-soft:#17443c;
--bar:#3fbd9f;--track:#30434f;--red:#ff9d94;--red-soft:#4c2523;--amber:#ffd27a;--amber-soft:#463616;--blue:#a5c3ff;--blue-soft:#21365c;
--gray-soft:#2c3d4c;--on-accent:#08251e;color-scheme:dark}
.kr *,.kr *::before,.kr *::after{box-sizing:border-box}
.kr :where(h1,h2,h3,p,ul,dl,dd){margin:0;padding:0}
.kr [hidden]{display:none!important}
.kr button,.kr input,.kr select,.kr textarea{font:inherit;color:inherit}
.kr button{cursor:pointer}
.kr button:disabled{cursor:not-allowed;opacity:.55}
.kr :focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.kr .kr-icon{width:20px;height:20px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.kr-main{padding:20px 24px 24px}
.kr-head{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.kr-brand{display:flex;align-items:center;gap:12px}
.kr h1{font-size:28px;line-height:1.3;font-weight:700}
.kr-logo{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:#153343;color:#8ff0d2}
.kr-logo .kr-icon{width:26px;height:26px;stroke-width:2.2}
.kr-updated{color:var(--sub);font-size:13px;margin-top:4px}
.kr-updated::before{content:"";display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--bar);margin-right:7px}
.kr-updated[data-state=error]::before{background:var(--red)}
.kr-actions{display:flex;gap:10px;flex-wrap:wrap;position:relative}
.kr .kr-button{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:8px 16px;border:1px solid var(--line);border-radius:8px;
background:var(--panel);color:var(--text);font-weight:600;text-decoration:none;white-space:nowrap}
.kr .kr-button:hover:not(:disabled){background:var(--soft)}
.kr .kr-primary,.kr .kr-primary:hover:not(:disabled){background:var(--accent);border-color:var(--accent);color:var(--on-accent)}
.kr .kr-bell[data-count]{background:var(--amber-soft);color:var(--amber);border-color:currentColor}
.kr-badge{font-size:13px;font-weight:700;padding:1px 8px;border-radius:6px;background:var(--gray-soft);color:var(--sub)}
.kr-bell[data-count] .kr-badge{background:var(--amber);color:var(--amber-soft)}
.kr-notices{position:absolute;z-index:5;top:calc(100% + 8px);right:0;width:min(380px,calc(100cqw - 32px));max-height:420px;overflow:auto;background:var(--panel);
border:1px solid var(--line);border-radius:12px;box-shadow:0 12px 32px rgba(10,30,45,.22);padding:14px}
.kr-notices h2{font-size:15px;margin-bottom:6px}
.kr .kr-notice{display:block;width:100%;text-align:left;padding:10px 8px;border:0;border-top:1px solid var(--line);background:none}
.kr .kr-notice:hover{background:var(--soft)}
.kr-notice strong{display:block;overflow-wrap:anywhere}
.kr-bar{display:flex;justify-content:space-between;align-items:flex-end;gap:16px;border-bottom:1px solid var(--line);margin-top:16px}
.kr-tabs{display:flex;gap:24px}
.kr .kr-tab{display:flex;align-items:center;gap:8px;min-height:48px;padding:8px 4px;border:0;border-bottom:3px solid transparent;background:none;color:var(--sub);font-weight:600;white-space:nowrap}
.kr .kr-tab[aria-selected=true]{color:var(--accent);border-color:var(--accent)}
.kr-themes{display:flex;align-items:center;gap:4px;padding-bottom:8px;color:var(--sub);font-size:14px}
.kr .kr-theme{min-height:36px;padding:4px 12px;border:1px solid transparent;border-radius:8px;background:none;color:var(--text)}
.kr .kr-theme[aria-pressed=true]{background:var(--soft);border-color:var(--line);font-weight:700}
.kr .kr-theme-select{display:none;min-height:44px;border:1px solid var(--line);border-radius:8px;background:var(--panel);padding:4px 8px;font-size:16px}
.kr-filters{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:var(--gap) 0}
.kr-chips{display:flex;gap:6px;flex-wrap:wrap}
.kr .kr-chip{display:flex;align-items:center;gap:8px;min-height:44px;padding:6px 12px;border:0;border-radius:8px;background:none;font-weight:600}
.kr .kr-chip:hover{background:var(--soft)}
.kr .kr-chip[aria-pressed=true]{background:var(--accent-soft);color:var(--accent)}
.kr-chip[aria-pressed=true] .kr-badge{background:var(--panel);color:var(--accent)}
.kr-chip .kr-badge[data-alert]{background:var(--red-soft);color:var(--red)}
.kr-search{display:flex;align-items:center;gap:8px;min-width:280px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:var(--panel);color:var(--sub)}
.kr-search:focus-within{outline:2px solid var(--accent);outline-offset:1px}
.kr .kr-search input{flex:1;min-width:0;height:42px;border:0;outline:0;background:none;color:var(--text);font-size:16px}
.kr-card{border:1px solid var(--line);border-radius:12px;background:var(--panel);overflow:hidden}
.kr-cols{display:grid;grid-template-columns:minmax(0,1fr) 190px 100px 200px 124px 20px;gap:16px;align-items:center;padding:var(--row) 20px}
.kr-list-head{background:var(--soft);color:var(--sub);font-size:13px;font-weight:600;padding-top:10px;padding-bottom:10px}
.kr .kr-row{width:100%;border:0;border-top:1px solid var(--line);background:none;text-align:left}
.kr .kr-row:hover{background:var(--soft)}
.kr .kr-row:focus-visible{outline-offset:-3px}
.kr-meta{display:block;color:var(--sub);font-size:13px;overflow-wrap:anywhere}
.kr-title{display:block;font-weight:700;font-size:1.07em;overflow-wrap:anywhere}
.kr-title .kr-icon{width:16px;height:16px;margin-left:6px;vertical-align:-3px;color:var(--sub)}
.kr-person{display:flex;align-items:center;gap:8px;min-width:0;overflow-wrap:anywhere}
.kr-avatar{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:50%;background:var(--blue-soft);color:var(--blue);font-weight:700;font-size:14px}
.kr[data-theme=compact] .kr-avatar{width:26px;height:26px;font-size:12px}
.kr-status{display:inline-block;justify-self:start;padding:4px 11px;border-radius:6px;font-weight:700;font-size:14px;white-space:nowrap;background:var(--gray-soft);color:var(--sub)}
.kr-status[data-status=進行中]{background:var(--blue-soft);color:var(--blue)}
.kr-status[data-status=確認待ち]{background:var(--amber-soft);color:var(--amber)}
.kr-status[data-status=差戻し]{background:var(--red-soft);color:var(--red)}
.kr-status[data-status=完了]{background:var(--accent-soft);color:var(--accent)}
.kr-progress{display:flex;align-items:center;gap:10px}
.kr-track{flex:1;height:8px;border-radius:4px;background:var(--track);overflow:hidden}
.kr-track span{display:block;height:100%;border-radius:4px;background:var(--bar)}
.kr-progress b{min-width:44px;text-align:right;font-variant-numeric:tabular-nums}
.kr-due{font-variant-numeric:tabular-nums}
.kr-due span{display:block;font-size:13px;color:var(--sub)}
.kr-due[data-late],.kr-due[data-late] span{color:var(--red);font-weight:700}
.kr-foot{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px;color:var(--sub);font-size:13px}
.kr-empty{padding:40px 20px;text-align:center;color:var(--sub)}
.kr-banner{padding:12px 16px;border-radius:8px;margin-bottom:14px;background:var(--amber-soft);color:var(--amber);overflow-wrap:anywhere}
.kr-banner[data-kind=error]{background:var(--red-soft);color:var(--red)}
.kr-banner a{color:inherit;font-weight:700}
.kr-banner ul{padding-left:20px;list-style:disc}
.kr-state{max-width:640px;margin:32px auto;padding:28px;border:1px solid var(--line);border-radius:12px;background:var(--panel)}
.kr-state h2{font-size:20px;margin-bottom:10px}
.kr-state p,.kr-state dl{margin-bottom:14px}
.kr-state dt{color:var(--sub);font-size:13px}
.kr-state dd{overflow-wrap:anywhere;margin-bottom:8px}
.kr-state label{display:flex;gap:10px;margin-bottom:16px}
.kr-state input{width:20px;height:20px;flex:none;margin:1px 0 0}
.kr-people{display:grid;gap:14px}
.kr-group-head{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 20px;background:var(--soft)}
.kr-group-head h2{font-size:16px}
.kr-group-stats{display:flex;gap:20px;color:var(--sub)}
.kr-group-stats b{color:var(--text)}
.kr-cal{display:grid;grid-template-columns:minmax(0,3fr) minmax(260px,2fr);gap:20px;align-items:start}
.kr-cal-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px}
.kr-cal-head h2{font-size:19px;min-width:120px;text-align:center}
.kr-cal-head .kr-chips{margin-left:auto}
.kr .kr-square{width:44px;padding:0}
.kr-week,.kr-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr))}
.kr-week span{padding:8px 0;text-align:center;color:var(--sub);font-size:13px;background:var(--soft)}
.kr .kr-day{display:flex;flex-direction:column;align-items:flex-start;gap:4px;min-height:74px;padding:8px;border:0;border-top:1px solid var(--line);border-left:1px solid var(--line);background:none;text-align:left}
.kr[data-theme=compact] .kr-day{min-height:54px;padding:5px}
.kr .kr-day:nth-child(7n+1){border-left:0}
.kr .kr-day:hover{background:var(--soft)}
.kr .kr-day:focus-visible{outline-offset:-3px}
.kr .kr-day[data-out]{color:var(--sub);background:var(--soft)}
.kr .kr-day[aria-pressed=true]{background:var(--accent-soft);box-shadow:inset 0 0 0 2px var(--accent)}
.kr-day[data-today] .kr-date{background:var(--accent);color:var(--on-accent)}
.kr-date{min-width:26px;line-height:26px;border-radius:13px;text-align:center;font-weight:600}
.kr-count{padding:0 8px;border-radius:6px;background:var(--blue-soft);color:var(--blue);font-weight:700;font-size:13px;white-space:nowrap}
.kr-agenda h3{padding:12px 16px;background:var(--soft);font-size:15px}
.kr .kr-agenda-item{display:grid;grid-template-columns:52px minmax(0,1fr) auto;gap:10px;align-items:center;width:100%;padding:12px 16px;border:0;border-top:1px solid var(--line);background:none;text-align:left}
.kr .kr-agenda-item:hover{background:var(--soft)}
.kr-dialog{width:min(720px,calc(100vw - 24px));max-height:calc(100dvh - 24px);padding:0;border:1px solid var(--line);border-radius:14px;background:var(--panel);color:var(--text);overflow:auto}
.kr-dialog::backdrop{background:rgba(8,22,32,.55)}
.kr-dialog-head{position:sticky;top:0;z-index:1;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;padding:18px 20px 14px;background:var(--panel);border-bottom:1px solid var(--line)}
.kr-dialog-head h2{font-size:20px;overflow-wrap:anywhere}
.kr-dialog-body{display:grid;gap:18px;padding:18px 20px 22px}
.kr-dialog-body .kr-banner{margin:0}
.kr-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:12px 16px}
.kr-facts dt,.kr-label{color:var(--sub);font-size:13px;font-weight:600}
.kr-facts dd{overflow-wrap:anywhere}
.kr-text{white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border-radius:8px;background:var(--soft)}
.kr-form{display:grid;gap:14px}
.kr .kr-field{display:block;width:100%;margin-top:4px;padding:10px;border:1px solid var(--line);border-radius:8px;background:var(--bg);font-size:16px}
.kr textarea.kr-field{min-height:120px;resize:vertical}
.kr input.kr-field{width:110px}
.kr-buttons{display:flex;gap:10px;flex-wrap:wrap}
.kr-hint{color:var(--sub);font-size:13px}
.kr-toast{position:fixed;z-index:10;left:50%;bottom:24px;transform:translateX(-50%);max-width:calc(100vw - 32px);padding:12px 18px;border-radius:8px;background:#17293a;color:#fff;box-shadow:0 8px 24px rgba(0,0,0,.3)}
.kr-toast:empty{display:none}
@container (max-width:900px){
.kr-cols{grid-template-columns:minmax(0,1fr) 130px 92px 130px 112px 20px;gap:10px}
.kr-cal{grid-template-columns:minmax(0,1fr)}
}
@container (max-width:680px){
.kr-main{padding:14px 12px 20px}
.kr h1{font-size:24px}
.kr-actions{width:100%}
.kr-actions .kr-button{flex:1;padding:8px 10px}
.kr-notices{right:auto;left:0}
.kr-bar{align-items:center;gap:8px}
.kr-tabs{gap:10px;min-width:0;overflow-x:auto;font-size:14px}
.kr-tab .kr-icon{display:none}
.kr-themes>span,.kr .kr-theme{display:none}
.kr .kr-theme-select{display:block;width:100px;flex:none}
.kr-search{width:100%;min-width:0}
.kr-chips .kr-chip{padding:6px 9px}
.kr-list-head{display:none}
.kr .kr-cols:not(.kr-list-head){grid-template-columns:minmax(0,1fr) auto;gap:8px 12px;padding:14px}
.kr-row>:nth-child(1){grid-column:1}
.kr-row>:nth-child(2){grid-row:2;grid-column:1}
.kr-row>:nth-child(3){grid-row:1;grid-column:2;justify-self:end;align-self:start}
.kr-row>:nth-child(4){grid-row:3;grid-column:1/-1}
.kr-row>:nth-child(5){grid-row:2;grid-column:2;text-align:right}
.kr-row>.kr-icon{display:none}
.kr-cal-head .kr-chips{margin-left:0;width:100%}
.kr .kr-day{align-items:center;min-height:60px;padding:6px 2px}
.kr-count{padding:0 5px;font-size:12px}
.kr-buttons .kr-button{flex:1}
}
@media (prefers-reduced-motion:no-preference){.kr [aria-busy=true] .kr-icon{animation:kr-spin 1s linear infinite}}
@keyframes kr-spin{to{transform:rotate(360deg)}}
`;
