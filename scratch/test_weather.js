import fetch from 'node-fetch';
import fs from 'fs';

async function testWeather() {
    try {
        const keys = JSON.parse(fs.readFileSync('api-keys.json', 'utf8'));
        const lat = 17.3850; // Hyderabad
        const lon = 78.4867;
        const url = `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${keys.weather}&units=metric`;
        console.log("Fetching:", url);
        const res = await fetch(url);
        console.log("Status:", res.status);
        const data = await res.json();
        console.log("Data:", JSON.stringify(data, null, 2));
    } catch (e) {
        console.error(e);
    }
}

testWeather();
