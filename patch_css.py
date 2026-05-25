import re

css_file = r"c:\Users\rames\OneDrive\Desktop\HarvestMind-1\client\css\landing.css"

with open(css_file, "r", encoding="utf-8") as f:
    css = f.read()

# 1. Global styles
global_add = """body {
  font-family: 'Outfit', sans-serif;
  background: var(--soil);
  color: var(--text);
  overflow-x: hidden;
  cursor: none;
}

img, video { max-width: 100%; height: auto; }
a, button { min-height: 44px; min-width: 44px; display: inline-flex; align-items: center; justify-content: center; }"""

css = css.replace("""body {
  font-family: 'Outfit', sans-serif;
  background: var(--soil);
  color: var(--text);
  overflow-x: hidden;
  cursor: none;
}""", global_add)


# 2. Nav links
nav_orig = ".nav-links { display: flex; gap: 2rem; list-style: none; }"
nav_new = """.nav-links {
  position: fixed; top: 0; right: -100%; height: 100vh;
  flex-direction: column; background: var(--soil);
  transition: right 0.3s ease; z-index: 999;
  display: flex; gap: 2rem; list-style: none;
  padding: 6rem 2rem 2rem; box-shadow: -5px 0 15px rgba(0,0,0,0.5);
  width: 250px;
}
.nav-links.menu-open { right: 0; }
.hamburger-btn {
  display: flex; flex-direction: column; gap: 5px; cursor: pointer;
  background: none; border: none; z-index: 1001; margin-left: auto;
}
.hamburger-btn span { display: block; width: 25px; height: 3px; background: var(--cream); }
"""
css = css.replace(nav_orig, nav_new)


# 3. Grid updates to mobile first (1fr)
css = css.replace(".about-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 5rem; align-items: center; }",
                  ".about-grid { display: grid; grid-template-columns: 1fr; gap: 5rem; align-items: center; }")

css = css.replace(".steps { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1.5rem; position: relative; }",
                  ".steps { display: grid; grid-template-columns: 1fr; gap: 1.5rem; position: relative; }")

css = css.replace(".outcomes-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; }",
                  ".outcomes-grid { display: grid; grid-template-columns: 1fr; gap: 1.5rem; }")

css = css.replace(".features-bento { display: grid; grid-template-columns: repeat(3, 1fr); grid-template-rows: auto; gap: 1.2rem; }",
                  ".features-bento { display: grid; grid-template-columns: 1fr; grid-template-rows: auto; gap: 1.2rem; }")

css = css.replace(".feat.large { grid-column: span 2; display: flex; gap: 2rem; align-items: center; }",
                  ".feat.large { grid-column: span 1; display: flex; gap: 2rem; align-items: center; flex-direction: column; }")

css = css.replace(".results-layout { display: grid; grid-template-columns: 1fr 1.3fr; gap: 5rem; align-items: start; }",
                  ".results-layout { display: grid; grid-template-columns: 1fr; gap: 5rem; align-items: start; }")

css = css.replace(".tech-stack { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1px; background: rgba(255,255,255,0.05); border-radius: 16px; overflow: hidden; }",
                  ".tech-stack { display: grid; grid-template-columns: 1fr; gap: 1px; background: rgba(255,255,255,0.05); border-radius: 16px; overflow: hidden; }")

css = css.replace(".testi-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; }",
                  ".testi-grid { display: grid; grid-template-columns: 1fr; gap: 1.5rem; }")

css = css.replace(".faq-layout { display: grid; grid-template-columns: 1fr 1.5fr; gap: 5rem; }",
                  ".faq-layout { display: grid; grid-template-columns: 1fr; gap: 5rem; }")

css = css.replace("display: grid; grid-template-columns: 1fr 1fr; gap: 5rem;\n  border: 1px solid rgba(122,182,72,0.15);",
                  "display: grid; grid-template-columns: 1fr; gap: 5rem;\n  border: 1px solid rgba(122,182,72,0.15);")


# 4. Breakpoints replacement
breakpoints_orig = """/* RESPONSIVE */
@media(max-width:900px) {
  nav { padding: 1rem 1.5rem; }
  .nav-links { display: none; }
  .about-grid, .results-layout, .faq-layout, .contact-wrap { grid-template-columns: 1fr; gap: 2.5rem; }
  .steps, .outcomes-grid, .features-bento, .testi-grid, .tech-stack { grid-template-columns: 1fr 1fr; }
  .feat.large { grid-column: span 1; flex-direction: column; }
  .about-orb { width: 240px; height: 240px; }
}
@media(max-width:600px) {
  .steps, .outcomes-grid, .features-bento, .testi-grid, .tech-stack { grid-template-columns: 1fr; }
  .form-row { grid-template-columns: 1fr; }
  .hero-stats { gap: 1.5rem; }
  .section-wrap { padding: 4rem 1.2rem; }
}"""

breakpoints_new = """/* RESPONSIVE (MOBILE FIRST) */
@media (min-width: 481px) {
  .steps, .testi-grid, .tech-stack { grid-template-columns: repeat(2, 1fr); }
  .about-orb { width: 280px; height: 280px; }
  .section-wrap { padding: 5rem 2rem; }
}

@media (min-width: 769px) {
  .outcomes-grid, .features-bento { grid-template-columns: repeat(2, 1fr); }
  .faq-layout, .contact-wrap { grid-template-columns: 1fr 1fr; }
  .about-grid, .results-layout { grid-template-columns: 1fr 1fr; }
  .feat.large { grid-column: span 2; flex-direction: row; }
  .form-row { grid-template-columns: 1fr 1fr; }
  .about-orb { width: 340px; height: 340px; }
}

@media (min-width: 1025px) {
  .steps { grid-template-columns: repeat(4, 1fr); }
  .outcomes-grid, .testi-grid { grid-template-columns: repeat(3, 1fr); }
  .features-bento { grid-template-columns: repeat(3, 1fr); }
  .feat.large { grid-column: span 2; flex-direction: row; }
  .results-layout { grid-template-columns: 1fr 1.3fr; }
  .tech-stack { grid-template-columns: repeat(4, 1fr); }
  .faq-layout { grid-template-columns: 1fr 1.5fr; }

  /* Restore Desktop Nav */
  .nav-links {
    position: static; flex-direction: row; height: auto; width: auto;
    background: none; right: auto; padding: 0; box-shadow: none; border: none;
  }
  .hamburger-btn { display: none; }
}
"""

css = css.replace(breakpoints_orig, breakpoints_new)

# Additional fix: we also need to adjust `nav-logo` min-height because `a` has min-height 44px
css = css.replace(".nav-logo {\n  font-family: 'Playfair Display', serif;", ".nav-logo {\n  font-family: 'Playfair Display', serif;\n  min-height: auto;")

with open(css_file, "w", encoding="utf-8") as f:
    f.write(css)

print("CSS updated successfully!")
