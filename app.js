// Förderkompass P0-Test – prüft, was das verwaltete iPad einer PWA erlaubt.
// Keine echten Daten. Ergebnisse liegen nur lokal (localStorage) auf dem Gerät.
"use strict";

const VERSION = "P0-Test v2 (16.12.2026)";
const TEST_PW = "p0-test-ohne-daten";   // fester Testschlüssel, auch im PC-Skript
const KDF_ITER = 200000;
const SPEICHER = "fk_p0_ergebnisse";

// ---------- Ergebnisse ----------
let ergebnisse = {};
try { ergebnisse = JSON.parse(localStorage.getItem(SPEICHER) || "{}"); } catch (e) { ergebnisse = {}; }

function setze(key, status, text) {
  // status: ok | fehler | teil
  const umgebung = istStandalone() ? "Home-Bildschirm" : "Safari";
  ergebnisse[key] = { s: status, t: text, zeit: new Date().toLocaleString("de-DE"), wo: umgebung };
  try { localStorage.setItem(SPEICHER, JSON.stringify(ergebnisse)); } catch (e) { /* egal */ }
  zeige(key);
  gesamtText();
}

function zeige(key) {
  const el = document.querySelector(`[data-erg="${key}"]`);
  const r = ergebnisse[key];
  if (!el || !r) return;
  const wort = { ok: "GEHT", fehler: "GEHT NICHT", teil: "TEILWEISE" }[r.s] || r.s;
  el.className = "erg " + (r.s === "ok" ? "ok" : r.s === "fehler" ? "fehler" : "teil");
  el.textContent = `${wort} – ${r.t}\n(${r.zeit}, ${r.wo})`;
}

function istStandalone() {
  return window.navigator.standalone === true ||
    window.matchMedia("(display-mode: standalone)").matches;
}

function geraet() {
  const ua = navigator.userAgent;
  const m = ua.match(/OS (\d+)_(\d+)(?:_(\d+))?/);
  const ios = m ? `${m[1]}.${m[2]}${m[3] ? "." + m[3] : ""}` : "?";
  // iPadOS meldet sich oft als Mac – dann zählt der Touch-Hinweis
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  return { ua, ios, ipad };
}

function gesamtText() {
  const g = geraet();
  const zeilen = [
    `Förderkompass ${VERSION}`,
    `Gerät: ${g.ipad ? "iPad" : "anderes Gerät"}, iOS/iPadOS ${g.ios}`,
    `UA: ${g.ua}`,
    ""
  ];
  const namen = {
    t1: "1 Seite lädt", t2: "2 Offline-Start", t3a: "3a Speichern", t3b: "3b Öffnen",
    t3c: "3c Direktzugriff", t4a: "4a Foto", t4b: "4b QR-Code", t5: "5 Verschlüsselung",
    t6: "6 Speicher", t7: "7 Heimnetz"
  };
  for (const k of Object.keys(namen)) {
    const r = ergebnisse[k];
    zeilen.push(r ? `${namen[k]}: ${r.s.toUpperCase()} – ${r.t} [${r.wo}, ${r.zeit}]`
                  : `${namen[k]}: nicht getestet`);
  }
  document.getElementById("gesamt").value = zeilen.join("\n");
}

async function kopieren() {
  const txt = document.getElementById("gesamt").value;
  try {
    await navigator.clipboard.writeText(txt);
    alert("Ergebnisse kopiert.");
  } catch (e) {
    const t = document.getElementById("gesamt");
    t.focus(); t.select();
    alert("Kopieren ging nicht automatisch – Text ist markiert, bitte selbst kopieren.");
  }
}

function zuruecksetzen() {
  if (!confirm("Alle Ergebnisse löschen?")) return;
  ergebnisse = {};
  localStorage.removeItem(SPEICHER);
  document.querySelectorAll("[data-erg]").forEach((el) => { el.className = "erg"; el.textContent = "–"; });
  gesamtText();
}

// ---------- Kopfzeile / Statusanzeige ----------
async function status() {
  const g = geraet();
  const sw = "serviceWorker" in navigator;
  const persist = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : "unbekannt";
  const zeilen = [
    VERSION,
    `iOS/iPadOS ${g.ios} · ${g.ipad ? "iPad" : "kein iPad erkannt"}`,
    `Gestartet: ${istStandalone() ? "vom Home-Bildschirm" : "im Browser"}`,
    `Netz: ${navigator.onLine ? "online" : "OFFLINE"}`,
    `Sichere Verbindung (HTTPS): ${window.isSecureContext ? "ja" : "nein"}`,
    `Service Worker: ${sw ? (navigator.serviceWorker.controller ? "aktiv" : "registriert/noch nicht aktiv") : "fehlt"}`,
    `Speicher dauerhaft: ${persist}`
  ];
  document.getElementById("status").textContent = zeilen.join("\n");
}

// ---------- Kryptografie (gleiches Format wie tools/p0_austausch_test.py) ----------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function schluessel(pw, salt) {
  const basis = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: KDF_ITER, hash: "SHA-256" },
    basis, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function verschluesseln(obj, pw) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await schluessel(pw, salt);
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key,
    new TextEncoder().encode(JSON.stringify(obj)));
  return JSON.stringify({ format: "fk-p0", v: 1, kdf: "PBKDF2-SHA256", iter: KDF_ITER,
    salt: b64(salt), iv: b64(iv), ct: b64(ct) });
}

async function entschluesseln(text, pw) {
  const p = JSON.parse(text);
  if (p.format !== "fk-p0") throw new Error("kein P0-Testformat");
  const key = await schluessel(pw, unb64(p.salt));
  const klar = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(p.iv) }, key, unb64(p.ct));
  return JSON.parse(new TextDecoder().decode(klar));
}

// ---------- 1 Seite lädt ----------
function t1() {
  setze("t1", "ok", `geladen von ${location.host || "lokal"}, ${location.protocol}`);
}

// ---------- 2 Offline ----------
function t2pruefen() {
  const sa = istStandalone(), off = !navigator.onLine;
  const swAktiv = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
  const info = `Home-Bildschirm: ${sa ? "ja" : "nein"}, offline: ${off ? "ja" : "nein"}, Service Worker aktiv: ${swAktiv ? "ja" : "nein"}`;
  if (sa && off) setze("t2", "ok", "App startet vom Home-Bildschirm ohne Netz. " + info);
  else if (!sa) setze("t2", "teil", "Noch nicht vom Home-Bildschirm gestartet. " + info);
  else setze("t2", "teil", "Gerät ist noch online – Flugmodus an, App schließen, neu starten. " + info);
}

// ---------- 3 Dateien ----------
let vorbereitet = null;  // Datei wird vorab erzeugt, damit „Teilen“ direkt im Tipp passiert

async function dateiVorbereiten() {
  const zeit = new Date();
  const stempel = zeit.toISOString().replace(/[-:]/g, "").slice(0, 15);
  const inhalt = { quelle: "ipad", zeit: zeit.toISOString(), text: "Hallo vom iPad – P0-Test, keine echten Daten." };
  const text = await verschluesseln(inhalt, TEST_PW);
  vorbereitet = new File([text], `p0test_ipad_${stempel}.txt`, { type: "text/plain" });
}

async function t3speichern(weg) {
  if (!vorbereitet) { setze("t3a", "fehler", "Testdatei konnte nicht erzeugt werden (Verschlüsselung?)."); return; }
  const datei = vorbereitet;
  if (weg === "teilen") {
    if (!navigator.canShare || !navigator.canShare({ files: [datei] })) {
      setze("t3a", "fehler", "Teilen von Dateien nicht verfügbar (navigator.canShare).");
      return;
    }
    try {
      await navigator.share({ files: [datei], title: datei.name });
      setze("t3a", "teil", `Teilen-Menü ging auf, ${datei.name} übergeben. Bitte melden: Ließ sich „In Dateien sichern“ → IServ-Ordner wählen?`);
    } catch (e) {
      setze("t3a", e.name === "AbortError" ? "teil" : "fehler", `Teilen: ${e.name}: ${e.message}`);
    }
  } else {
    try {
      const url = URL.createObjectURL(datei);
      const a = document.createElement("a");
      a.href = url; a.download = datei.name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setze("t3a", "teil", `Download von ${datei.name} angestoßen. Bitte melden: Wo landete die Datei (Downloads? Auswahl möglich?)`);
    } catch (e) {
      setze("t3a", "fehler", `Download: ${e.name}: ${e.message}`);
    }
  }
  dateiVorbereiten();  // für den nächsten Versuch einen neuen Namen
}

function t3oeffnen(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onerror = () => setze("t3b", "fehler", `Lesen fehlgeschlagen: ${r.error}`);
  r.onload = async () => {
    const text = r.result;
    try {
      const obj = await entschluesseln(text, TEST_PW);
      setze("t3b", "ok", `${f.name} (${f.size} Byte) gelesen und entschlüsselt. Quelle: ${obj.quelle}, erzeugt ${obj.zeit}. Inhalt: „${obj.text}“`);
    } catch (e) {
      setze("t3b", "teil", `${f.name} (${f.size} Byte) gelesen, aber keine P0-Testdatei (${e.message}). Lesen geht also.`);
    }
    input.value = "";
  };
  r.readAsText(f);
}

function t3c() {
  const open = "showOpenFilePicker" in window, save = "showSaveFilePicker" in window,
        dir = "showDirectoryPicker" in window;
  if (open && save) setze("t3c", "ok", `Direktzugriff vorhanden (Ordner: ${dir ? "ja" : "nein"}).`);
  else setze("t3c", "fehler", "Kein Direktzugriff auf Ordner (wie erwartet bei Safari) – es bleiben Dateiauswahl und Teilen/Download.");
}

// ---------- 4 Kamera ----------
function t4foto(input) {
  const f = input.files && input.files[0];
  if (!f) return;
  const img = new Image();
  img.onload = () => {
    setze("t4a", "ok", `Foto erhalten: ${img.naturalWidth}×${img.naturalHeight} px, ${(f.size / 1024 / 1024).toFixed(1)} MB, Typ ${f.type || "?"}.`);
    URL.revokeObjectURL(img.src);
  };
  img.onerror = () => setze("t4a", "teil", `Datei erhalten (${f.type}, ${f.size} Byte), Anzeige ging nicht (HEIC?).`);
  img.src = URL.createObjectURL(f);
  input.value = "";
}

let strom = null, laeuft = false;
async function t4qrStart() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    setze("t4b", "fehler", "Kamera-Zugriff aus der Seite nicht verfügbar (getUserMedia fehlt).");
    return;
  }
  try {
    strom = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch (e) {
    setze("t4b", "fehler", `Kamera verweigert/gesperrt: ${e.name}: ${e.message}`);
    return;
  }
  const v = document.getElementById("video");
  v.hidden = false; v.srcObject = strom;
  await v.play().catch(() => {});
  const c = document.createElement("canvas"), ctx = c.getContext("2d", { willReadFrequently: true });
  laeuft = true;
  const start = Date.now();
  const schritt = () => {
    if (!laeuft) return;
    if (v.readyState >= 2 && v.videoWidth) {
      const w = 640, h = Math.round(640 * v.videoHeight / v.videoWidth);
      c.width = w; c.height = h;
      ctx.drawImage(v, 0, 0, w, h);
      const code = jsQR(ctx.getImageData(0, 0, w, h).data, w, h);
      if (code && code.data) {
        const kurz = code.data.length > 60 ? code.data.slice(0, 60) + " …" : code.data;
        setze("t4b", "ok", `QR-Code erkannt nach ${((Date.now() - start) / 1000).toFixed(1)} s: „${kurz}“`);
        t4qrStopp();
        return;
      }
    }
    requestAnimationFrame(schritt);
  };
  requestAnimationFrame(schritt);
  setze("t4b", "teil", "Kamera läuft – QR-Code vor die Kamera halten …");
}

function t4qrStopp() {
  laeuft = false;
  if (strom) strom.getTracks().forEach((t) => t.stop());
  strom = null;
  document.getElementById("video").hidden = true;
}

// ---------- 5 Verschlüsselung ----------
async function t5() {
  try {
    const t0 = performance.now();
    const probe = { text: "Prüftext äöüß – P0", zahl: 42 };
    const paket = await verschluesseln(probe, TEST_PW);
    const zurueck = await entschluesseln(paket, TEST_PW);
    let falsch = "nicht geprüft";
    try { await entschluesseln(paket, "falsches-passwort"); falsch = "NICHT erkannt (Fehler!)"; }
    catch (e) { falsch = "abgewiesen (richtig)"; }
    const ms = Math.round(performance.now() - t0);
    const gleich = JSON.stringify(zurueck) === JSON.stringify(probe);
    setze("t5", gleich ? "ok" : "fehler",
      `Hin und zurück ${gleich ? "identisch" : "UNTERSCHIEDLICH"}, falsches Passwort ${falsch}, Dauer ${ms} ms (inkl. 3× Schlüsselableitung).`);
  } catch (e) {
    setze("t5", "fehler", `${e.name}: ${e.message}`);
  }
}

// ---------- 6 Speicher (IndexedDB) ----------
function idb() {
  return new Promise((ok, nein) => {
    const r = indexedDB.open("fk_p0", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("werte");
    r.onsuccess = () => ok(r.result);
    r.onerror = () => nein(r.error);
  });
}

async function t6() {
  try {
    const db = await idb();
    const alt = await new Promise((ok, nein) => {
      const q = db.transaction("werte").objectStore("werte").get("zaehler");
      q.onsuccess = () => ok(q.result); q.onerror = () => nein(q.error);
    });
    const neu = { n: (alt ? alt.n : 0) + 1, zeit: new Date().toLocaleString("de-DE") };
    await new Promise((ok, nein) => {
      const tx = db.transaction("werte", "readwrite");
      tx.objectStore("werte").put(neu, "zaehler");
      tx.oncomplete = ok; tx.onerror = () => nein(tx.error);
    });
    let persist = "nicht verfügbar";
    if (navigator.storage && navigator.storage.persist) persist = (await navigator.storage.persist()) ? "gewährt" : "nicht gewährt";
    let platz = "";
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      platz = `, Kontingent ca. ${Math.round(e.quota / 1024 / 1024)} MB`;
    }
    const text = alt
      ? `Zähler ${neu.n} (vorher ${alt.n} vom ${alt.zeit}) – Speicher blieb erhalten. Dauerhaft: ${persist}${platz}.`
      : `Zähler neu angelegt (1). Jetzt iPad neu starten und nochmal tippen. Dauerhaft: ${persist}${platz}.`;
    setze("t6", alt ? "ok" : "teil", text);
  } catch (e) {
    setze("t6", "fehler", `IndexedDB: ${e.name}: ${e.message}`);
  }
}

// ---------- 7 Heimnetz ----------
async function t7() {
  const adr = heimAdresse();
  if (!adr) { alert("Bitte die Adresse vom PC eintragen."); return; }
  try { localStorage.setItem("fk_p0_heim", adr); } catch (e) { /* egal */ }
  const ab = new AbortController();
  const timer = setTimeout(() => ab.abort(), 6000);
  try {
    const r = await fetch(adr, { signal: ab.signal, cache: "no-store" });
    const txt = (await r.text()).slice(0, 80);
    // Nur die Antwort der PC-Probe zählt (tools/p0_austausch_test.py server).
    if (r.ok && txt.startsWith("Foerderkompass-PC")) {
      setze("t7", "ok", `Aus der App erreicht (${adr}): „${txt}“`);
    } else {
      setze("t7", "fehler", `Unter ${adr} hat etwas anderes geantwortet (HTTP ${r.status}), nicht die PC-Probe. Adresse prüfen (so, wie der PC sie anzeigt, mit http:// und Port).`);
    }
  } catch (e) {
    const grund = e.name === "AbortError" ? "Zeitüberschreitung (nicht erreichbar)" : `${e.name}: ${e.message}`;
    const http = adr.startsWith("http:") ? " Vermutlich blockiert, weil die App über HTTPS läuft und die Adresse nur HTTP ist (erwartet)." : "";
    setze("t7", "fehler", `Aus der App nicht erreichbar: ${grund}.${http} Bitte zusätzlich „In Safari öffnen“ probieren und melden, ob die Seite dort erscheint.`);
  } finally {
    clearTimeout(timer);
  }
}

// Adresse aus dem Feld; fehlt "http://", wird es ergänzt (sonst hängt der
// Browser die Eingabe als Pfad an die github.io-Adresse an).
function heimAdresse() {
  let adr = document.getElementById("heimAdresse").value.trim();
  if (adr && !/^https?:\/\//i.test(adr)) adr = "http://" + adr;
  return adr;
}

function t7link() {
  const adr = heimAdresse();
  if (adr) window.open(adr, "_blank");
}

// ---------- Start ----------
window.addEventListener("load", async () => {
  Object.keys(ergebnisse).forEach(zeige);
  try { document.getElementById("heimAdresse").value = localStorage.getItem("fk_p0_heim") || ""; } catch (e) { /* egal */ }
  t1();
  t3c();
  if ("serviceWorker" in navigator) {
    try { await navigator.serviceWorker.register("sw.js"); } catch (e) { /* Status zeigt es */ }
  }
  try { await dateiVorbereiten(); } catch (e) { setze("t5", "fehler", `Web Crypto: ${e.name}: ${e.message}`); }
  status();
  gesamtText();
  window.addEventListener("online", status);
  window.addEventListener("offline", status);
});
