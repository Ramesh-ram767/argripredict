import fs from 'fs';
import path from 'path';

const file = path.join(process.cwd(), 'public', 'insurance.html');
let html = fs.readFileSync(file, 'utf-8');

// The original UI has an "#insurance-risk-level" text, we will inject a dynamic shield container into the center of the panel
const structureStr = `<div id="insurance-status-panel" class="status-panel loading">
                    <div>
                        <h2>Registration Status</h2>
                        <p id="insurance-reg-status" class="status-value">Loading...</p>
                    </div>
                    <div>
                        <h2>Current Weather Risk</h2>
                        <p id="insurance-risk-level" class="status-value">Scanning...</p>
                    </div>
                </div>`;

const newStructureStr = `<!-- PMFBY Shield Block -->
                <div id="insurance-status-panel" class="status-panel loading" style="display:flex; flex-direction:row; align-items:center; justify-content:space-around;">
                    <div style="flex:1; text-align:center;">
                        <h2 style="font-size:0.8rem; text-transform:uppercase; color:var(--muted); letter-spacing:1px; margin-bottom:0.5rem;">Protection Grid</h2>
                        <div id="shield-container" class="shield-icon glow-calm" style="margin: 1rem auto; width: 100px; height: 100px; border-radius: 50%; display:flex; align-items:center; justify-content:center; background: rgba(255,255,255,0.1); backdrop-filter:blur(5px);">
                            🛡️
                        </div>
                    </div>
                    <div style="flex:2; display:flex; flex-direction:column; gap:1.5rem;">
                        <div>
                            <h2>Registration Status</h2>
                            <p id="insurance-reg-status" class="status-value">Loading...</p>
                        </div>
                        <div>
                            <h2>Current Weather Risk</h2>
                            <p id="insurance-risk-level" class="status-value">Scanning...</p>
                        </div>
                    </div>
                </div>`;

html = html.replace(structureStr, newStructureStr);

fs.writeFileSync(file, html, 'utf-8');
