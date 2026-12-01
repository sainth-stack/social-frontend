import sharp from "sharp";
import { fileURLToPath } from "node:url";

const width = 1536;
const height = 1024;
const font = 'font-family="Arial, Helvetica, sans-serif"';
const text = (x, y, size, content, fill = "#142e3b", weight = 400, extra = "") =>
  `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" ${extra}>${content}</text>`;
const arrow = (x, y, color) => `<g transform="translate(${x} ${y})" fill="none" stroke="${color}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><path d="M0 12h30M18 0l12 12-12 12"/></g>`;
const header = (color) => `${text(88, 98, 25, "STUDIO /", color, 800)}${text(246, 98, 25, "COLLECTION", color, 400, 'letter-spacing="4"')}${text(1448, 98, 19, "ILLUSTRATIVE DESIGN", color, 500, 'text-anchor="end" letter-spacing="3"')}`;
const footer = (label, color) => `<path d="M88 914h1360" stroke="${color}" opacity=".2"/>${text(88, 959, 19, label, color, 600, 'letter-spacing="2"')}${text(1448, 959, 19, "YOUR BRAND. YOUR MESSAGE.", color, 500, 'text-anchor="end" letter-spacing="2"')}`;
const definitions = `<defs>
  <linearGradient id="blue" x2="1" y2="1"><stop stop-color="#2969e8"/><stop offset="1" stop-color="#173dc2"/></linearGradient>
  <linearGradient id="paper" x2=".8" y2="1"><stop stop-color="#fffdf7"/><stop offset="1" stop-color="#e8e8dc"/></linearGradient>
  <linearGradient id="coral" x2="1" y2="1"><stop stop-color="#f47c60"/><stop offset="1" stop-color="#e44c40"/></linearGradient>
  <filter id="shadow" x="-50%" y="-50%" width="200%" height="220%"><feDropShadow dx="0" dy="24" stdDeviation="24" flood-color="#102d52" flood-opacity=".16"/></filter>
  <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="10" stdDeviation="10" flood-color="#183934" flood-opacity=".12"/></filter>
</defs>`;

const hero = `
<rect width="1536" height="1024" fill="#edf2fc"/>
<path d="M911 0h625v1024H810c190-170 220-310 137-473S788 154 911 0Z" fill="#e0e9fa"/>
${header("#1d3d74")}
<rect x="88" y="208" width="234" height="42" rx="21" fill="#dce7ff"/>
${text(111, 236, 17, "IDEAS INTO IMPACT", "#2252bc", 700, 'letter-spacing="2"')}
${text(82, 365, 94, "Make your", "#122b57", 800, 'letter-spacing="-4"')}
${text(82, 470, 94, "next move", "#122b57", 800, 'letter-spacing="-4"')}
${text(82, 575, 94, "matter.", "#2459d3", 800, 'letter-spacing="-4"')}
${text(88, 646, 27, "A fresh perspective. A clear message.", "#526685")}
${text(88, 685, 27, "A brand worth paying attention to.", "#526685")}
<rect x="88" y="747" width="292" height="72" rx="36" fill="#163c85"/>
${text(123, 792, 22, "Explore what’s next", "#ffffff", 600)}${arrow(405, 771, "#163c85")}
<g transform="rotate(-8 1115 520)">
  <rect x="857" y="244" width="497" height="575" rx="32" fill="url(#blue)" filter="url(#shadow)"/>
  <circle cx="1105" cy="520" r="185" fill="none" stroke="#ffffff" stroke-opacity=".18" stroke-width="1"/>
  <circle cx="1105" cy="520" r="137" fill="none" stroke="#ffffff" stroke-opacity=".2" stroke-width="1"/>
  <path d="M987 641V426h78v215Zm112 0V345h78v296Zm112 0V494h78v147Z" fill="#cde5ff"/>
  <path d="m981 545 109-109 88 47 104-117m-61 0h61v61" fill="none" stroke="#e1fa9e" stroke-width="19" stroke-linejoin="round"/>
  ${text(899, 302, 18, "A NEW PERSPECTIVE", "#ffffff", 600, 'letter-spacing="3"')}
  <path d="M900 704h410" stroke="#ffffff" stroke-opacity=".3"/>
  ${text(900, 758, 25, "Built around your next idea.", "#ffffff", 500)}
</g>
<g filter="url(#soft)"><rect x="1186" y="186" width="236" height="96" rx="20" fill="#ffffff"/>
<circle cx="1232" cy="234" r="22" fill="#e4f2dc"/><path d="m1222 234 7 7 13-15" fill="none" stroke="#335838" stroke-width="4"/>
${text(1270, 229, 18, "YOUR NEXT", "#62708b", 500)}${text(1270, 253, 19, "CHAPTER", "#122b57", 700)}</g>
${footer("01 / MARKETING HERO", "#29456f")}`;

const promo = `
<rect width="1536" height="1024" fill="#f7eddf"/>
<rect x="0" y="0" width="1536" height="1024" fill="url(#paper)" opacity=".5"/>
${header("#542f28")}
<rect x="58" y="166" width="1420" height="700" rx="36" fill="url(#coral)"/>
<path d="M1096 166h346a36 36 0 0 1 36 36v628a36 36 0 0 1-36 36h-179c-188-142-273-387-167-700Z" fill="#e95c48"/>
<g fill="none" stroke="#ffd5ab" stroke-width="2" opacity=".5"><circle cx="1164" cy="491" r="276"/><circle cx="1164" cy="491" r="230"/><circle cx="1164" cy="491" r="184"/></g>
<rect x="112" y="224" width="220" height="42" rx="21" fill="#572b27"/>
${text(137, 252, 17, "JUST LAUNCHED", "#fff8ed", 700, 'letter-spacing="2"')}
${text(106, 384, 96, "Something", "#502923", 800, 'letter-spacing="-4"')}
${text(106, 488, 96, "good just", "#502923", 800, 'letter-spacing="-4"')}
${text(106, 592, 96, "got here.", "#fff7e9", 800, 'letter-spacing="-4"')}
${text(112, 661, 27, "Meet your next everyday favourite.", "#502923")}
<rect x="112" y="715" width="254" height="70" rx="35" fill="#fff7e9"/>
${text(147, 759, 22, "Discover the new", "#502923", 700)}${arrow(390, 739, "#502923")}
<g transform="rotate(12 1150 520)" filter="url(#shadow)">
  <rect x="954" y="274" width="352" height="470" rx="24" fill="#fff9e9"/>
  <path d="M954 298a24 24 0 0 1 24-24h304a24 24 0 0 1 24 24v268H954Z" fill="#8faba1"/>
  <ellipse cx="1130" cy="533" rx="115" ry="17" fill="#536f65" opacity=".2"/>
  <path d="M1057 353h130l-10 166q-56 34-110 0Z" fill="#f5ebd8"/>
  <path d="M1182 379h19q46 0 35 48-10 38-55 27" fill="none" stroke="#f5ebd8" stroke-width="20"/>
  <ellipse cx="1122" cy="353" rx="65" ry="17" fill="#d8cbb1"/>
  <ellipse cx="1122" cy="352" rx="52" ry="10" fill="#583e2c"/>
  ${text(989, 623, 21, "THE EVERYDAY EDIT", "#27463b", 700, 'letter-spacing="2"')}
  ${text(989, 665, 25, "Made for little rituals.", "#52695e")}
  <path d="M989 701h72" stroke="#27463b" stroke-width="3"/>
</g>
<g transform="translate(1313 266)"><path d="m0-60 12 35 36-17-17 36 36 12-36 12 17 36-36-17-12 35-12-35-36 17 17-36-36-12 36-12-17-36 36 17Z" fill="#f9df84"/></g>
${footer("02 / LAUNCH &amp; ANNOUNCEMENT", "#542f28")}`;

const editorial = `
<rect width="1536" height="1024" fill="#f3f0e5"/>
${header("#24483c")}
<path d="M88 155h1360" stroke="#24483c" stroke-opacity=".25"/>
${text(88, 225, 18, "NOTES ON BUILDING SOMETHING MEANINGFUL", "#547060", 600, 'letter-spacing="2"')}
${text(82, 350, 91, "Good ideas", "#24483c", 400, 'font-family="Georgia, serif" letter-spacing="-3"')}
${text(82, 453, 91, "deserve to", "#24483c", 400, 'font-family="Georgia, serif" letter-spacing="-3"')}
${text(82, 556, 91, "be shared.", "#24483c", 400, 'font-family="Georgia, serif" font-style="italic" letter-spacing="-3"')}
<path d="M88 602h124" stroke="#a8613e" stroke-width="4"/>
${text(88, 666, 27, "Share what you know.", "#526656")}
${text(88, 706, 27, "Start a conversation that matters.", "#526656")}
${text(88, 810, 19, "PERSPECTIVES / YOUR BRAND", "#24483c", 700, 'letter-spacing="2"')}
<path d="M881 169h567v676H881Z" fill="#24483c"/>
<g stroke="#466b59" fill="none" stroke-width="1"><path d="M936 845V437a228 228 0 0 1 456 0v408"/><path d="M974 845V437a190 190 0 0 1 380 0v408"/><path d="M1012 845V437a152 152 0 0 1 304 0v408"/></g>
<circle cx="1340" cy="277" r="47" fill="#d8a36e"/>
<g filter="url(#soft)">
  <path d="m947 660 296-102 141 103-295 107Z" fill="#d3a87e"/>
  <path d="m1089 768 295-107v35l-295 106Z" fill="#ac805b"/>
  <path d="m947 660 142 108v34L947 694Z" fill="#c29267"/>
  <path d="m966 640 280-96 119 89-280 99Z" fill="#faf2db"/>
  <path d="m966 640 119 92v24l-119-91Z" fill="#e3d8ba"/>
  <path d="m1085 732 280-99v25l-280 98Z" fill="#f2e7cb"/>
  <path d="m982 609 283-96 79 60-283 98Z" fill="#9ba58c"/>
  <path d="m1061 671 283-98v36l-283 99Z" fill="#788971"/>
  <path d="m982 609 79 62v37l-79-62Z" fill="#89977b"/>
  <path d="m1005 608 252-85" stroke="#c2cbb5" stroke-width="2"/>
  <path d="m1203 619 0 90 21-7 0-90Z" fill="#b9623e"/>
</g>
${text(914, 828, 16, "A LITTLE SPACE FOR A BIG IDEA.", "#eee8d6", 500, 'letter-spacing="2"')}
${footer("03 / BRAND STORY &amp; EDITORIAL", "#24483c")}`;

const extraDesigns = [
  ["warm-organic", "LIFESTYLE / WELLBEING", ["Find your", "everyday balance."], "#f6efe0", "#324b3f", "#b3c4a0", "A little room to slow down.", "nature"],
  ["luxury-premium", "DESIGN / CRAFT", ["Considered in", "every detail."], "#202929", "#f3e7d0", "#c2a478", "Thoughtful design. Quiet distinction.", "product"],
  ["playful-fun", "IDEAS / CREATIVITY", ["Make room for", "a little wonder."], "#fff0c8", "#452e58", "#b6a2e8", "A fresh way to see the everyday.", "shapes"],
  ["corporate-wave", "BUSINESS / CONNECTION", ["Connecting ideas.", "Creating possibilities."], "#f5f8fc", "#102b50", "#ed2540", "A wider perspective for your business.", "wave"],
  ["startup-launch", "STARTUPS / INNOVATION", ["Build what", "comes next."], "#edf5ff", "#102848", "#ef3349", "Turn a bold idea into your next chapter.", "rocket"],
  ["product-showcase", "PRODUCT / SOFTWARE", ["Your next idea,", "in focus."], "#efeafa", "#392b59", "#9380bd", "A clearer way to show what you build.", "software"],
  ["event-spotlight", "CONVERSATIONS / IDEAS", ["A conversation", "worth joining."], "#182c52", "#fff5df", "#edaf68", "New perspectives. Meaningful connections.", "event"],
  ["educational-grid", "LEARN / EXPLORE", ["Small steps.", "Clearer thinking."], "#eaf3f0", "#224c46", "#74b9a2", "A practical guide to your next idea.", "grid"],
  ["quote-spotlight", "A FRESH PERSPECTIVE", ["Let your", "perspective lead."], "#f9eee8", "#633f44", "#cc8e7c", "Make space for what you believe in.", "quote"],
  ["case-study", "STORIES / PROGRESS", ["From a challenge", "to a new chapter."], "#ecf0fa", "#263b65", "#7196cd", "The thinking behind the work.", "case"],
  ["community-story", "PEOPLE / TOGETHER", ["Better ideas", "start together."], "#fbefd8", "#624933", "#d8a76c", "Different perspectives. Shared possibilities.", "people"],
  ["service-spotlight", "EXPERTISE / DIRECTION", ["Your next chapter,", "supported."], "#eaf3f8", "#214859", "#69afc3", "Practical support for your next move.", "service"],
  ["seasonal-campaign", "MOMENTS / CELEBRATION", ["A moment worth", "celebrating."], "#f8e9df", "#773a35", "#cc826b", "Mark the moment. Share the joy.", "celebration"],
];

const illustration = (kind, ink, accent) => {
  if (kind === "software") return `<rect x="12" y="115" width="486" height="365" rx="24" fill="${ink}"/><rect x="29" y="133" width="452" height="320" rx="12" fill="#faf8ff"/><path d="M29 189h452" stroke="${accent}" stroke-width="2"/><g fill="${accent}"><circle cx="55" cy="160" r="6"/><circle cx="77" cy="160" r="6"/><circle cx="99" cy="160" r="6"/></g><rect x="49" y="210" width="110" height="220" rx="10" fill="${accent}" opacity=".2"/><rect x="181" y="210" width="279" height="85" rx="10" fill="${accent}" opacity=".4"/><rect x="181" y="314" width="129" height="116" rx="10" fill="${accent}" opacity=".15"/><rect x="330" y="314" width="130" height="116" rx="10" fill="${accent}" opacity=".25"/><path d="M200 243h220m-220 24h150M68 242h65m-65 30h51m-51 30h65" stroke="${ink}" stroke-width="7" opacity=".35"/><path d="M214 480v62m82-62v62m-135 8h185" stroke="${ink}" stroke-width="16" stroke-linecap="round"/>`;
  if (kind === "celebration") return `<path d="M45 220q210-152 420 0" fill="none" stroke="${ink}" stroke-width="4"/><path d="m63 207 43 58 16-82m36-15 35 65 29-78m35-3 21 80 39-66m35 8 7 82 56-54" fill="${accent}"/><rect x="106" y="380" width="300" height="194" rx="15" fill="${accent}"/><rect x="87" y="347" width="338" height="66" rx="12" fill="${ink}"/><path d="M249 348v226" stroke="#f7ead4" stroke-width="32"/><path d="M250 347c-130-14-142-132-59-100 31 12 59 100 59 100Zm0 0c130-14 142-132 59-100-31 12-59 100-59 100Z" fill="none" stroke="${ink}" stroke-width="18"/><g fill="${accent}"><circle cx="60" cy="310" r="10"/><circle cx="453" cy="333" r="9"/><path d="m130 90 8 23 25 1-19 16 6 24-20-14-21 14 7-24-20-16 25-1Z"/></g>`;
  if (kind === "wave") return `<g fill="${ink}" opacity=".1">${Array.from({ length: 14 }, (_, row) => Array.from({ length: 22 }, (_, col) => {
    const x = col * 22; const y = row * 22;
    return ((col - 10) ** 2 / 110 + (row - 6) ** 2 / 40 < 1 && (col + row) % 7 !== 0) ? `<circle cx="${x}" cy="${y}" r="5"/>` : "";
  }).join("")).join("")}</g><path d="M-30 460Q210 310 520 405v255H-30Z" fill="${accent}" opacity=".2"/><path d="M-30 530Q190 370 520 465v195H-30Z" fill="${accent}"/><path d="M-30 590Q240 410 520 545v115H-30Z" fill="${ink}"/><path d="M30 240Q240 290 430 55" stroke="${ink}" stroke-opacity=".3" fill="none" stroke-width="3"/><path d="m414 38 50-17-24 47-8-17-18-13Z" fill="${ink}"/>`;
  if (kind === "rocket") return `<g opacity=".16" fill="${ink}">${[30,100,170,260,340,410].map((x,i)=>`<rect x="${x}" y="${440-i*20}" width="46" height="${160+i*20}"/>`).join("")}</g><path d="M10 590Q330 550 358 187" stroke="${accent}" stroke-width="35" opacity=".2" fill="none"/><g transform="rotate(25 340 210)"><path d="M340 30Q425 123 390 295h-100q-35-172 50-265Z" fill="#ffffff" stroke="${ink}" stroke-opacity=".15" stroke-width="3"/><path d="M340 30q40 45 52 95H288q12-50 52-95Z" fill="${accent}"/><circle cx="340" cy="171" r="32" fill="${ink}"/><circle cx="340" cy="171" r="23" fill="#80bfd8"/><path d="m290 235-52 90 61-28m91-62 52 90-61-28" fill="${accent}"/><path d="m308 306 32 114 32-114" fill="#edb45d"/></g>`;
  if (kind === "product") return `<ellipse cx="250" cy="509" rx="208" ry="37" fill="${ink}" opacity=".12"/><rect x="54" y="490" width="392" height="100" rx="16" fill="${accent}"/><path d="M176 170q74-30 148 0v271q-74 35-148 0Z" fill="url(#paper)"/><ellipse cx="250" cy="170" rx="74" ry="23" fill="${accent}"/><rect x="209" y="106" width="82" height="54" rx="12" fill="${ink}"/><rect x="196" y="270" width="108" height="80" rx="4" fill="${accent}" opacity=".7"/><path d="M221 296h58m-58 20h40" stroke="${ink}" stroke-width="4" opacity=".55"/>`;
  if (kind === "nature") return `<path d="M0 570q260-180 520-30v120H0Z" fill="${accent}"/><path d="M214 381h140l-14 145q-56 37-112 0Z" fill="#e3c9a5"/><g stroke="${ink}" stroke-width="5" fill="${accent}"><path d="M283 391V155m0 142-87-75m87 7 92-85m-92 206 96-66" fill="none"/><ellipse cx="220" cy="231" rx="47" ry="18" transform="rotate(40 220 231)"/><ellipse cx="352" cy="167" rx="47" ry="18" transform="rotate(-42 352 167)"/><ellipse cx="351" cy="304" rx="47" ry="18" transform="rotate(-30 351 304)"/></g><circle cx="100" cy="135" r="64" fill="#e1bd7c" opacity=".7"/>`;
  if (kind === "people") return `<circle cx="115" cy="195" r="52" fill="${accent}"/><circle cx="267" cy="150" r="59" fill="#b77c60"/><circle cx="410" cy="210" r="48" fill="#9dafa3"/><path d="M28 427v-91q87-142 174 0v91" fill="${ink}"/><path d="M171 438V297q96-130 192 0v141" fill="${accent}"/><path d="M332 450v-97q78-133 156 0v97" fill="#829d8b"/><path d="M0 450h510v42H0Z" fill="${ink}"/><path d="M55 492v110m390-110v110" stroke="${ink}" stroke-width="22"/>`;
  if (kind === "quote") return `${text(38, 250, 250, "“", accent, 700, 'font-family="Georgia, serif"')}<path d="M80 310h340m-340 47h298m-298 47h236" stroke="${ink}" stroke-width="12" opacity=".5"/><circle cx="108" cy="497" r="28" fill="${accent}"/><path d="M164 488h177m-177 24h116" stroke="${ink}" stroke-width="8" opacity=".4"/>`;
  if (kind === "grid") return [0,1,2].map((i)=>`<g transform="translate(28 ${70+i*173})"><rect width="450" height="145" rx="20" fill="#ffffff"/>${text(25,60,35,`0${i+1}`,accent,700)}<path d="M118 47h266m-266 30h205m-205 25h234" stroke="${ink}" stroke-width="8" opacity=".35"/></g>`).join("");
  if (kind === "case") return `<rect x="15" y="86" width="225" height="433" rx="20" fill="#ffffff"/><rect x="260" y="86" width="225" height="433" rx="20" fill="${ink}"/>${text(42,142,18,"THE CHALLENGE",ink,700)}${text(287,142,18,"THE APPROACH","#ffffff",700)}<path d="M45 199h156m-156 30h122m-122 30h140m-140 30h91" stroke="${accent}" stroke-width="9"/><g fill="none" stroke="${accent}" stroke-width="8"><circle cx="303" cy="217" r="13"/><circle cx="303" cy="283" r="13"/><circle cx="303" cy="349" r="13"/><path d="M334 217h110m-110 66h92m-92 66h103"/></g><path d="M293 415h156m-156 30h122" stroke="#ffffff" stroke-width="7" opacity=".4"/>`;
  if (kind === "event") return `<circle cx="250" cy="270" r="196" fill="none" stroke="${accent}" stroke-width="2"/><circle cx="250" cy="270" r="147" fill="none" stroke="${accent}" stroke-width="30" opacity=".3"/><rect x="215" y="119" width="70" height="194" rx="35" fill="${accent}"/><path d="M178 237v45a72 72 0 0 0 144 0v-45m-72 118v91m-68 0h136" fill="none" stroke="${accent}" stroke-width="14" stroke-linecap="round"/><path d="M50 536h400" stroke="${accent}" stroke-width="3"/>`;
  if (kind === "service") return `<rect x="56" y="91" width="365" height="429" rx="25" fill="#ffffff" transform="rotate(-7 240 300)"/><g stroke="${ink}" stroke-width="9" opacity=".4"><path d="M130 215h216m-216 42h160m-160 42h190"/></g><circle cx="325" cy="412" r="100" fill="${accent}"/><path d="m274 413 34 35 65-78" fill="none" stroke="#ffffff" stroke-width="14" stroke-linecap="round"/>`;
  return `<circle cx="250" cy="275" r="185" fill="${accent}"/><path d="M72 445V243q128-161 256 0v202Z" fill="${ink}"/><path d="m333 85 23 62 66-17-30 60 51 45-66 6-14 65-33-57-66 10 41-53-33-58 61 24Z" fill="#e6b65d"/><circle cx="421" cy="460" r="62" fill="#ffffff" opacity=".7"/><path d="M56 534q170-81 388 0" fill="none" stroke="${ink}" stroke-width="9"/>`;
};

const renderExtra = ([, label, lines, background, ink, accent, subhead, kind], index) => `
<rect width="1536" height="1024" fill="${background}"/>${header(ink)}
<rect x="870" y="171" width="578" height="677" rx="32" fill="${accent}" opacity=".12"/>
<g transform="translate(900 194)">${illustration(kind, ink, accent)}</g>
${text(88,240,18,label,ink,700,'letter-spacing="3"')}
${lines.map((line,i)=>text(82,389+i*107,kind === "wave" ? 62 : 76,line,ink,700,'letter-spacing="-3"')).join("")}
<path d="M88 557h125" stroke="${accent}" stroke-width="6"/>
${text(88,631,25,subhead,ink,400)}
<rect x="88" y="705" width="236" height="70" rx="35" fill="${ink}"/>
${text(121,750,21,"Explore the story",background,600)}${arrow(350,729,ink)}
${footer(`${String(index+4).padStart(2,"0")} / ${label.replaceAll("&", "&amp;")}`,ink)}`;

for (const [name, artwork] of [
  ["clean-professional", hero],
  ["bold-vibrant", promo],
  ["minimal-elegant", editorial],
  ...extraDesigns.map((design,index)=>[design[0],renderExtra(design,index)]),
]) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" ${font}>${definitions}${artwork}</svg>`;
  const target = fileURLToPath(new URL(`../public/images/style-presets/style-${name}.jpg`, import.meta.url));
  await sharp(Buffer.from(svg)).jpeg({ quality: 94, chromaSubsampling: "4:4:4" }).toFile(target);
  console.log(`Rendered ${name}: ${width} × ${height}`);
}