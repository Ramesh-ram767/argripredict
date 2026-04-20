import fs from 'fs';
import path from 'path';

const publicDir = path.join(process.cwd(), 'public');
const files = fs.readdirSync(publicDir).filter(f => f.endsWith('.html'));

files.forEach(file => {
    const filePath = path.join(publicDir, file);
    let html = fs.readFileSync(filePath, 'utf-8');

    // 1. Inject global-init.js into <head> (AS EARLY AS POSSIBLE)
    if (!html.includes('global-init.js')) {
        html = html.replace('<head>', '<head>\n    <script src="/js/global-init.js"></script>');
    }

    // 2. Inject i18n.js before </body>
    if (!html.includes('i18n.js')) {
        html = html.replace('</body>', '    <script src="/js/i18n.js"></script>\n</body>');
    }

    // 3. For the landing page (index.html), ensure it also has the theme-responsive style.css if needed, 
    // but landing.css now has its own overrides. We just need to make sure global-init is there.

    fs.writeFileSync(filePath, html, 'utf-8');
    console.log(`Patched ${file}`);
});
