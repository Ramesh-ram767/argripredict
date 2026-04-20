import fs from 'fs';
import path from 'path';

const htmls = ['analytics.html', 'dashboard.html', 'flood.html', 'insurance.html', 'map.html', 'marketplace.html', 'prediction.html', 'profile.html', 'soil-testing.html'];
const cssLink = `    <link rel="stylesheet" href="/css/animations.css">\n`;

for (const file of htmls) {
    const pt = path.join(process.cwd(), 'public', file);
    if (!fs.existsSync(pt)) continue;
    let html = fs.readFileSync(pt, 'utf-8');
    
    // Inject scripts
    if (!html.includes('animations.css')) {
        let replacement = html.includes('weather.css') ? ('</head>') : ('</head>');
        html = html.replace('</head>', cssLink + '</head>');
        fs.writeFileSync(pt, html, 'utf-8');
        console.log("Injected animations to", file);
    }
}
