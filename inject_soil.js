import fs from 'fs';
import path from 'path';

const file = path.join(process.cwd(), 'public', 'soil-testing.html');
let html = fs.readFileSync(file, 'utf-8');

const targetPH = `<div class="metric-box" style="border-left-color: #F59E0B;">
                            <div class="metric-label">Acidity (pH)</div>
                            <div class="metric-value" id="val-ph">6.5</div>
                        </div>`;

const replacePH = `<div class="metric-box" style="border-left-color: #F59E0B; display: flex; flex-direction:column; align-items:center;">
                            <div class="metric-label" style="margin-bottom:0.8rem;">Acidity (pH)</div>
                            <div style="position:relative; display:inline-block; width:100px; height:100px;">
                                <svg viewBox="0 0 36 36" class="circular-chart">
                                    <path class="circle-bg" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" />
                                    <path class="circle" stroke="#F59E0B" id="ph-gauge-circle" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" style="stroke-dasharray: 46.4, 100;" />
                                </svg>
                                <div id="val-ph" style="position:absolute; top:50%; left:50%; transform:translate(-50%, -50%); font-weight:800; font-size:1.4rem; color:var(--accent);">6.5</div>
                            </div>
                        </div>`;

const targetHumid = `<div class="metric-box" style="border-left-color: #3B82F6;">
                            <div class="metric-label">Soil Humidity</div>
                            <div class="metric-value" id="val-humid">42<small>%</small></div>
                        </div>`;

const replaceHumid = `<div class="metric-box" style="border-left-color: #3B82F6; position:relative; overflow:hidden;">
                            <div class="water-wave water-wave-back" style="opacity:0.2;"></div>
                            <div class="water-wave" style="opacity:0.4;"></div>
                            <div style="position:relative; z-index:2;">
                                <div class="metric-label">Soil Humidity</div>
                                <div class="metric-value" id="val-humid">42<small>%</small></div>
                            </div>
                        </div>`;

// Using replace with a generic regex matcher handles \r\n vs \n issues
html = html.replace(/<div class="metric-box" style="border-left-color: #F59E0B;">\s*<div class="metric-label">Acidity \(pH\)<\/div>\s*<div class="metric-value" id="val-ph">6\.5<\/div>\s*<\/div>/, replacePH);
html = html.replace(/<div class="metric-box" style="border-left-color: #3B82F6;">\s*<div class="metric-label">Soil Humidity<\/div>\s*<div class="metric-value" id="val-humid">42<small>%<\/small><\/div>\s*<\/div>/, replaceHumid);

fs.writeFileSync(file, html, 'utf-8');
