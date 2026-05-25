const fs = require('fs');
const path = require('path');

const dir = 'public';
const files = fs.readdirSync(dir).filter(f => f.endsWith('.html'));
const htmlFiles = new Set(files);
const missing = new Set();

const check = (file) => {
    const content = fs.readFileSync(file, 'utf8');
    const regex = /(?:href=["']|window\.location(?:\.href)?\s*=\s*["']|window\.location\.replace\(["'])([^"'#\?]+)(?:["'#\?])/g;
    let match;
    while ((match = regex.exec(content)) !== null) {
        let link = match[1];
        if (link.startsWith('/') && !link.startsWith('/css/') && !link.startsWith('/images/') && !link.startsWith('/js/')) {
            let p = link.substring(1);
            if (p && !htmlFiles.has(p)) {
                missing.add(link + ' in ' + file);
            }
        }
    }
};

files.forEach(f => check(path.join(dir, f)));

const jsDir = path.join(dir, 'js');
if (fs.existsSync(jsDir)) {
    fs.readdirSync(jsDir).filter(f => f.endsWith('.js')).forEach(f => check(path.join(jsDir, f)));
}

console.log([...missing].join('\n'));
