import fs from 'fs';
import path from 'path';

const htmls = ['analytics.html', 'dashboard.html', 'flood.html', 'insurance.html', 'map.html', 'marketplace.html', 'prediction.html', 'profile.html', 'soil-testing.html'];

for (const file of htmls) {
    const pt = path.join(process.cwd(), 'public', file);
    if (!fs.existsSync(pt)) continue;
    let html = fs.readFileSync(pt, 'utf-8');
    
    // Inject scripts
    if (!html.includes('utils.js')) {
        html = html.replace('</body>', '    <script src="/js/utils.js"></script>\n</body>');
        fs.writeFileSync(pt, html, 'utf-8');
        console.log("Injected utilities to", file);
    }
}
