import fs from 'fs';
import path from 'path';

const file = path.join(process.cwd(), 'public', 'soil-testing.html');
let html = fs.readFileSync(file, 'utf-8');

const targetRegex = /document\.getElementById\('val-humid'\)\.innerHTML = `\$\{humid\}<small>%<\/small>`;\s*document\.getElementById\('val-temp'\)\.innerHTML = `\$\{temp\}<small>°C<\/small>`;\s*document\.getElementById\('val-ph'\)\.innerHTML = ph;\s*document\.getElementById\('val-ec'\)\.innerHTML = `\$\{ec\}<small>dS\/m<\/small>`;/;

const replacement = `window.animateCountUp(document.getElementById('val-humid'), humid, 1500, '<small>%</small>');
                    window.animateCountUp(document.getElementById('val-temp'), temp, 1500, '<small>°C</small>');
                    
                    document.getElementById('val-ph').innerHTML = ph;
                    const phCircle = document.getElementById('ph-gauge-circle');
                    if (phCircle) {
                         const phPercentage = (ph / 14) * 100;
                         phCircle.style.strokeDasharray = \`\${phPercentage}, 100\`;
                    }
                    
                    window.animateCountUp(document.getElementById('val-ec'), ec, 1500, '<small>dS/m</small>');`;

html = html.replace(targetRegex, replacement);

fs.writeFileSync(file, html, 'utf-8');
