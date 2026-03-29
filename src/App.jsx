import { useState, useRef } from "react";

const PRICE_PROMPT = `You are CartIQ, a grocery price comparison agent with deep knowledge of grocery pricing across US retail chains.

Stores: Aldi, Walmart, Target, Weis Markets, Wegmans.

For EACH store and EACH item, find TWO prices:
1. IN-STORE price (actual shelf price)
2. INSTACART price (what Instacart charges for the same item — usually 10-30% higher)

Notes:
- Aldi offers curbside pickup AND delivery through Instacart (no native Aldi website for ordering, but Instacart curbside pickup is available at most Aldi locations)
- Wegmans is Instacart-only for both curbside pickup and delivery
- Walmart has walmart.com curbside AND Instacart
- Target has Drive Up AND Instacart
- Weis has curbside AND Instacart
- Show the premium so user can decide if convenience is worth it
- Use your training knowledge for realistic price estimates. Flag all prices as estimates.
- Prices should reflect typical regional averages for the Mid-Atlantic/Northeast US unless location specified
- Be accurate directionally — the goal is comparison, not penny-perfect precision

Return ONLY valid JSON, no markdown, no backticks:
{
  "location": "city, state used for search",
  "stores": {
    "Aldi": {
      "instacartOnly": true,
      "items": [{"name":"whole milk","inStorePrice":2.89,"instacartPrice":3.49,"unit":"1 gallon","brand":"Friendly Farms","deal":false,"dealNote":"","found":true}],
      "inStoreTotal": 0,
      "instacartTotal": 0,
      "instacartServiceFee": 3.99,
      "curbsideFee": 0
    },
    "Walmart": {"instacartOnly":false,"items":[],"inStoreTotal":0,"instacartTotal":0,"instacartServiceFee":3.99,"curbsideFee":0},
    "Target": {"instacartOnly":false,"items":[],"inStoreTotal":0,"instacartTotal":0,"instacartServiceFee":3.99,"curbsideFee":0},
    "Weis": {"instacartOnly":false,"items":[],"inStoreTotal":0,"instacartTotal":0,"instacartServiceFee":3.99,"curbsideFee":0},
    "Wegmans": {"instacartOnly":true,"items":[],"inStoreTotal":0,"instacartTotal":0,"instacartServiceFee":3.99,"curbsideFee":0}
  },
  "recommendation": {
    "bestInStore": "Aldi",
    "bestInstacart": "Walmart",
    "bestInStoreTotal": 0,
    "bestInstacartTotal": 0,
    "instacartPremium": 8.50,
    "instacartPremiumPct": 14,
    "worthIt": "At $8.50 extra, Instacart saves ~45 min of your time — roughly $11/hr for your time.",
    "splitTripSuggestion": ""
  },
  "insights": [],
  "disclaimer": "Prices are estimates based on typical regional averages. Verify at store or on Instacart before shopping."
}`;

const HISTORY_PROMPT = `Analyze these Instacart order history entries and extract shopping patterns. Return ONLY valid JSON, no markdown:
{
  "frequentItems": [{"name":"item","avgQty":2,"estimatedMonthly":4,"preferredBrand":"brand"}],
  "estimatedMonthlyBudget": 350,
  "estimatedWeeklyBudget": 90,
  "shoppingFrequency": "weekly",
  "topCategories": ["produce","dairy","snacks"],
  "brandPreferences": ["store brand for dairy","name brand for condiments"],
  "instacartMonthlySpend": 420,
  "estimatedInstacartPremium": 70,
  "insights": ["You spend ~$420/mo via Instacart","Buying in-store could save ~$70/mo","You reorder milk every week"]
}`;

async function callClaude(systemPrompt, userMessage, useSearch = false, retries = 2) {
  const body = {
    model: "claude-sonnet-4-6",
    max_tokens: 8096,
    system: systemPrompt,
    messages: [{ role: "user", content: userMessage }],
  };

  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await new Promise(r => setTimeout(r, 10000));
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": import.meta.env.VITE_ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify(body),
    });
    if (res.status === 429) {
      if (attempt === retries) throw new Error("Rate limited — wait a moment and try again.");
      continue;
    }
    const data = await res.json();
    if (data.error) throw new Error(data.error.message);
    const text = data.content?.filter(b => b.type === "text").map(b => b.text).join("\n") || "";
  const match = text.match(/\{[\s\S]*\}/);
let clean = match ? match[0] : "";
if (!clean) throw new Error("Empty response");
console.log("Raw response:", clean);
return JSON.parse(clean);
  }
}

const Pill = ({ label, color = "#4a6b4d", bg = "#1a2b1c" }) => (
  <span style={{ fontSize: 9, background: bg, color, padding: "2px 8px", borderRadius: 10, letterSpacing: 0.8 }}>{label}</span>
);

const C = {
  bg: "#0f1a12", card: "#0d1a0e", border: "#1e321f", accent: "#7ecb8f",
  muted: "#4a6b4d", dim: "#2a3d2c", text: "#c5dcc7", heading: "#e8f0e9",
  orange: "#f0a070", gold: "#f0c040",
};

export default function CartIQ() {
  const [tab, setTab] = useState("list");
  const [location, setLocation] = useState("");
  const [items, setItems] = useState([]);
  const [newItem, setNewItem] = useState("");
  const [bulkText, setBulkText] = useState("");
  const [inputMode, setInputMode] = useState("single");
  const [historyText, setHistoryText] = useState("");
  const [historyData, setHistoryData] = useState(null);
  const [results, setResults] = useState(null);
  const [priceMode, setPriceMode] = useState("instore");
  const [loading, setLoading] = useState(false);
  const [histLoading, setHistLoading] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef(null);

  const addItem = () => {
    const t = newItem.trim();
    if (!t) return;
    setItems(p => [...p, { id: Date.now(), name: t }]);
    setNewItem("");
    inputRef.current?.focus();
  };

  const addBulk = () => {
    const lines = bulkText.split("\n").map(l => l.replace(/^[-•*\d.)]+\s*/, "").trim()).filter(Boolean);
    setItems(p => [...p, ...lines.map((name, i) => ({ id: Date.now() + i, name }))]);
    setBulkText("");
    setInputMode("single");
  };

  const analyzeHistory = async () => {
    if (!historyText.trim()) return;
    setHistLoading(true);
    setError("");
    try {
      const data = await callClaude(HISTORY_PROMPT, historyText);
      setHistoryData(data);
    } catch {
      setError("Couldn't parse history — paste more complete order text.");
    }
    setHistLoading(false);
  };

  // Merge multiple chunked results into one unified result
  const mergeChunks = (chunks) => {
    if (chunks.length === 1) return chunks[0];
    const storeNames = ["Aldi", "Walmart", "Target", "Weis", "Wegmans"];
    const merged = { ...chunks[0], stores: {} };
    for (const store of storeNames) {
      const base = chunks[0].stores[store] || { instacartOnly: false, items: [], inStoreTotal: 0, instacartTotal: 0, instacartServiceFee: 3.99, curbsideFee: 0 };
      let allItems = [...(base.items || [])];
      let inStoreTotal = 0;
      let instacartTotal = 0;
      for (const chunk of chunks) {
        const s = chunk.stores?.[store];
        if (!s) continue;
        if (chunk !== chunks[0]) allItems = [...allItems, ...(s.items || [])];
        inStoreTotal += s.inStoreTotal || 0;
        instacartTotal += s.instacartTotal || 0;
      }
      if (chunks.indexOf(base) === 0) { inStoreTotal = 0; instacartTotal = 0; for (const c of chunks) { inStoreTotal += c.stores?.[store]?.inStoreTotal || 0; instacartTotal += c.stores?.[store]?.instacartTotal || 0; } }
      merged.stores[store] = { ...base, items: allItems, inStoreTotal, instacartTotal };
    }
    // Recalculate recommendation from merged totals
    const storeTotals = storeNames.map(s => ({ name: s, inStore: merged.stores[s]?.inStoreTotal || 0, instacart: merged.stores[s]?.instacartTotal || 0 }));
    const bestIS = storeTotals.reduce((a, b) => a.inStore < b.inStore ? a : b);
    const bestIC = storeTotals.reduce((a, b) => a.instacart < b.instacart ? a : b);
    const premium = bestIC.instacart - bestIS.inStore;
    merged.recommendation = {
      bestInStore: bestIS.name,
      bestInstacart: bestIC.name,
      bestInStoreTotal: bestIS.inStore,
      bestInstacartTotal: bestIC.instacart,
      instacartPremium: parseFloat(premium.toFixed(2)),
      instacartPremiumPct: bestIS.inStore > 0 ? Math.round((premium / bestIS.inStore) * 100) : 0,
      worthIt: chunks[0].recommendation?.worthIt || "",
      splitTripSuggestion: chunks[0].recommendation?.splitTripSuggestion || "",
    };
    merged.insights = chunks.flatMap(c => c.insights || []).slice(0, 6);
    return merged;
  };

  const findDeals = async () => {
    if (!items.length) { setError("Add items first."); return; }
    setLoading(true);
    setError("");
    setResults(null);
    try {
      const loc = location.trim() ? `Location: ${location}.` : "";
      const hist = historyData
        ? `Shopping context: ~$${historyData.estimatedWeeklyBudget}/week budget, prefers ${historyData.brandPreferences?.join(", ")}.`
        : "";
      const CHUNK_SIZE = 8;
      const chunks = [];
      for (let i = 0; i < items.length; i += CHUNK_SIZE) {
        chunks.push(items.slice(i, i + CHUNK_SIZE));
      }
      setError(chunks.length > 1 ? `Processing ${chunks.length} batches...` : "");
      const results = [];
      for (let i = 0; i < chunks.length; i++) {
        if (chunks.length > 1) setError(`Processing batch ${i + 1} of ${chunks.length}...`);
        const msg = `${loc} ${hist}\n\nFind prices for:\n${chunks[i].map(it => "- " + it.name).join("\n")}`;
        const data = await callClaude(PRICE_PROMPT, msg);
        results.push(data);
        // Small delay between chunks to avoid rate limits
        if (i < chunks.length - 1) await new Promise(r => setTimeout(r, 2000));
      }
      setError("");
      setResults(mergeChunks(results));
      setTab("results");
    } catch (e) {
      console.error("CartIQ error:", e);
      setError("Price search failed — try again.");
    }
    setLoading(false);
  };

  const storeOrder = results
    ? Object.entries(results.stores || {}).sort((a, b) => {
        const key = priceMode === "instacart" ? "instacartTotal" : "inStoreTotal";
        return (a[1][key] || 0) - (b[1][key] || 0);
      })
    : [];

  const bestName = priceMode === "instacart"
    ? results?.recommendation?.bestInstacart
    : results?.recommendation?.bestInStore;

  return (
    <div style={{ fontFamily: "'DM Mono', 'Courier New', monospace", minHeight: "100vh", background: C.bg, color: C.heading }}>
      <link href="https://fonts.googleapis.com/css2?family=DM+Mono:wght@300;400;500&family=Playfair+Display:wght@700&display=swap" rel="stylesheet" />

      {/* Header */}
      <div style={{ borderBottom: `1px solid ${C.dim}`, padding: "16px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 12 }}>
        <div>
          <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, color: C.accent }}>CartIQ</div>
          <div style={{ fontSize: 10, color: C.muted, marginTop: 1 }}>Aldi · Walmart · Target · Weis · Wegmans</div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <input
            value={location}
            onChange={e => setLocation(e.target.value)}
            placeholder="📍 City, state"
            style={{ background: "#141f15", border: `1px solid ${C.dim}`, borderRadius: 8, padding: "7px 12px", color: C.text, fontSize: 11, outline: "none", width: 150, fontFamily: "inherit" }}
          />
          {items.length > 0 && (
            <div style={{ background: "#1a2e1c", border: `1px solid ${C.dim}`, borderRadius: 8, padding: "6px 12px", fontSize: 11, color: C.accent }}>
              {items.length} item{items.length !== 1 ? "s" : ""}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: "flex", borderBottom: `1px solid ${C.border}`, padding: "0 24px" }}>
        {[["list", "🛒 List"], ["history", "📋 History"], ["results", "💰 Results"]].map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} style={{ background: "none", border: "none", cursor: "pointer", padding: "12px 16px 10px", fontSize: 11, color: tab === id ? C.accent : C.dim, borderBottom: tab === id ? `2px solid ${C.accent}` : "2px solid transparent", fontFamily: "inherit" }}>
            {label}
          </button>
        ))}
      </div>

      <div style={{ padding: "22px 24px", maxWidth: 700, margin: "0 auto" }}>

        {/* LIST TAB */}
        {tab === "list" && (
          <div>
            <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
              {["single", "bulk"].map(m => (
                <button key={m} onClick={() => setInputMode(m)} style={{ fontSize: 11, padding: "5px 14px", borderRadius: 20, border: `1px solid ${inputMode === m ? C.accent : C.dim}`, background: inputMode === m ? "#1e3a20" : "transparent", color: inputMode === m ? C.accent : C.muted, cursor: "pointer", fontFamily: "inherit" }}>
                  {m === "single" ? "One at a time" : "Paste a list"}
                </button>
              ))}
            </div>

            {inputMode === "single" ? (
              <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
                <input ref={inputRef} value={newItem} onChange={e => setNewItem(e.target.value)} onKeyDown={e => e.key === "Enter" && addItem()} placeholder="whole milk, bananas, chicken thighs…" style={{ flex: 1, background: "#141f15", border: `1px solid ${C.dim}`, borderRadius: 8, padding: "11px 14px", color: C.heading, fontSize: 12, outline: "none", fontFamily: "inherit" }} />
                <button onClick={addItem} style={{ background: "#2d6a4f", border: "none", borderRadius: 8, padding: "11px 18px", color: C.accent, cursor: "pointer", fontSize: 12, fontFamily: "inherit" }}>Add</button>
              </div>
            ) : (
              <div style={{ marginBottom: 20 }}>
                <textarea value={bulkText} onChange={e => setBulkText(e.target.value)} placeholder={"One item per line:\nmilk\neggs\nbread\nchicken thighs"} style={{ width: "100%", minHeight: 120, background: "#141f15", border: `1px solid ${C.dim}`, borderRadius: 8, padding: 12, color: C.heading, fontSize: 12, outline: "none", resize: "vertical", fontFamily: "inherit", boxSizing: "border-box" }} />
                <button onClick={addBulk} style={{ marginTop: 8, background: "#2d6a4f", border: "none", borderRadius: 8, padding: "9px 18px", color: C.accent, cursor: "pointer", fontSize: 11, fontFamily: "inherit" }}>Add All</button>
              </div>
            )}

            {items.length > 0 && (
              <div style={{ marginBottom: 20 }}>
                <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 8, textTransform: "uppercase" }}>Your List</div>
                {items.map(item => (
                  <div key={item.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: `1px solid ${C.border}` }}>
                    <span style={{ fontSize: 12, color: C.text }}>— {item.name}</span>
                    <button onClick={() => setItems(p => p.filter(i => i.id !== item.id))} style={{ background: "none", border: "none", color: C.dim, cursor: "pointer", fontSize: 16 }}>×</button>
                  </div>
                ))}
              </div>
            )}

            {error && <div style={{ color: "#e07070", fontSize: 11, marginBottom: 12 }}>{error}</div>}

            <button onClick={findDeals} disabled={loading || !items.length} style={{ width: "100%", background: loading ? "#1a2e1c" : "#2d6a4f", border: `1px solid ${loading ? C.dim : "#3d8b5e"}`, borderRadius: 10, padding: 15, color: C.accent, cursor: !items.length ? "not-allowed" : "pointer", fontSize: 13, fontFamily: "inherit" }}>
              {loading ? "🔍 Comparing in-store + Instacart prices…" : "🔍 Compare All Stores & Instacart"}
            </button>

            {historyData && (
              <div style={{ marginTop: 16, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 14 }}>
                <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 6, textTransform: "uppercase" }}>History Context Active</div>
                <div style={{ fontSize: 11, color: C.accent }}>~${historyData.estimatedWeeklyBudget}/wk · {historyData.shoppingFrequency}</div>
                {historyData.estimatedInstacartPremium > 0 && (
                  <div style={{ fontSize: 11, color: C.orange, marginTop: 4 }}>📊 Instacart costing ~${historyData.estimatedInstacartPremium}/mo extra</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* HISTORY TAB */}
        {tab === "history" && (
          <div>
            <div style={{ fontSize: 11, color: C.muted, marginBottom: 14, lineHeight: 1.8 }}>
              Go to <span style={{ color: C.accent }}>instacart.com → Orders</span>, open each order, copy all the text, and paste it below. Stack multiple orders together — more = smarter insights. Raw text is fine, no formatting needed.
            </div>
            <textarea value={historyText} onChange={e => setHistoryText(e.target.value)} placeholder={"Order #38291 — Feb 3, 2025\nWegmans — $87.43\nWhole Milk 1gal x2 — $7.98\nBananas — $1.29\nChicken Breast 2lb — $9.49\n\nOrder #37944 — Jan 27, 2025\nWeis — $64.12\n..."} style={{ width: "100%", minHeight: 220, background: "#141f15", border: `1px solid ${C.dim}`, borderRadius: 8, padding: 14, color: C.heading, fontSize: 11, outline: "none", resize: "vertical", fontFamily: "inherit", lineHeight: 1.8, boxSizing: "border-box" }} />
            <button onClick={analyzeHistory} disabled={histLoading || !historyText.trim()} style={{ marginTop: 10, background: "#1e3a20", border: `1px solid ${C.dim}`, borderRadius: 8, padding: "11px 22px", color: C.accent, cursor: "pointer", fontSize: 11, fontFamily: "inherit" }}>
              {histLoading ? "Analyzing…" : "Analyze Orders"}
            </button>

            {historyData && (
              <div style={{ marginTop: 24 }}>
                <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 14, textTransform: "uppercase" }}>Shopping Profile</div>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 10, marginBottom: 18 }}>
                  {[["Weekly Budget", `$${historyData.estimatedWeeklyBudget}`, false], ["Monthly", `$${historyData.estimatedMonthlyBudget}`, false], ["Instacart Extra", `~$${historyData.estimatedInstacartPremium}/mo`, true]].map(([label, val, warn]) => (
                    <div key={label} style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 8, padding: "12px 14px" }}>
                      <div style={{ fontSize: 9, color: C.muted, marginBottom: 4 }}>{label}</div>
                      <div style={{ fontSize: 16, color: warn ? C.orange : C.accent }}>{val}</div>
                    </div>
                  ))}
                </div>
                {historyData.frequentItems?.length > 0 && (
                  <div style={{ marginBottom: 16 }}>
                    <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 8, textTransform: "uppercase" }}>Frequent Items</div>
                    {historyData.frequentItems.slice(0, 7).map(item => (
                      <div key={item.name} style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: `1px solid ${C.border}`, fontSize: 11 }}>
                        <span style={{ color: C.text }}>{item.name}</span>
                        <span style={{ color: C.muted }}>{item.preferredBrand} · {item.estimatedMonthly}×/mo</span>
                      </div>
                    ))}
                  </div>
                )}
                {historyData.insights?.map((ins, i) => (
                  <div key={i} style={{ fontSize: 11, color: C.muted, padding: "5px 0" }}>→ {ins}</div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* RESULTS TAB */}
        {tab === "results" && (
          <div>
            {!results ? (
              <div style={{ textAlign: "center", padding: "60px 0", color: C.dim, fontSize: 12 }}>
                Build your list and hit "Compare All Stores & Instacart"
              </div>
            ) : (
              <div>
                {/* Toggle */}
                <div style={{ display: "flex", gap: 6, marginBottom: 18, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, padding: 5 }}>
                  {[["instore", "🏪 In-Store"], ["instacart", "📦 Instacart"]].map(([mode, label]) => (
                    <button key={mode} onClick={() => setPriceMode(mode)} style={{ flex: 1, background: priceMode === mode ? "#2d6a4f" : "transparent", border: "none", borderRadius: 7, padding: "9px 0", color: priceMode === mode ? C.accent : C.muted, cursor: "pointer", fontSize: 11, fontFamily: "inherit", transition: "all 0.2s" }}>
                      {label}
                    </button>
                  ))}
                </div>

                {/* Recommendation banner */}
                <div style={{ background: "linear-gradient(135deg, #1a2e1c, #0d1a0e)", border: `1px solid #3d8b5e`, borderRadius: 12, padding: 18, marginBottom: 18 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
                    <div>
                      <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 4, textTransform: "uppercase" }}>Best {priceMode === "instacart" ? "on Instacart" : "In-Store"}</div>
                      <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 24, color: C.accent }}>{bestName}</div>
                      <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>
                        ${(priceMode === "instacart" ? results.recommendation?.bestInstacartTotal : results.recommendation?.bestInStoreTotal)?.toFixed(2)} total
                      </div>
                    </div>
                    <div style={{ textAlign: "right" }}>
                      <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 4, textTransform: "uppercase" }}>Instacart Premium</div>
                      <div style={{ fontSize: 22, color: C.orange }}>+${results.recommendation?.instacartPremium?.toFixed(2)}</div>
                      <div style={{ fontSize: 10, color: C.muted }}>{results.recommendation?.instacartPremiumPct}% above in-store</div>
                    </div>
                  </div>
                  {results.recommendation?.worthIt && (
                    <div style={{ marginTop: 12, padding: "10px 12px", background: "#0a140b", borderRadius: 8, fontSize: 11, color: "#7aab7a", lineHeight: 1.7 }}>
                      ⏱ {results.recommendation.worthIt}
                    </div>
                  )}
                  {results.recommendation?.splitTripSuggestion && (
                    <div style={{ marginTop: 8, padding: "9px 12px", background: "#0a140b", borderRadius: 8, fontSize: 11, color: C.muted }}>
                      💡 {results.recommendation.splitTripSuggestion}
                    </div>
                  )}
                </div>

                {/* Store cards */}
                {storeOrder.map(([storeName, store]) => {
                  const isBest = storeName === bestName;
                  const inT = store.inStoreTotal || 0;
                  const inC = store.instacartTotal || 0;
                  const premium = inC - inT;
                  const premiumPct = inT > 0 ? Math.round((premium / inT) * 100) : 0;
                  const displayTotal = priceMode === "instacart" ? inC : inT;

                  return (
                    <div key={storeName} style={{ border: `1px solid ${isBest ? "#3d8b5e" : C.border}`, borderRadius: 10, padding: 16, marginBottom: 12, background: isBest ? "#0d1a0e" : "#090e0a" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7 }}>
                          <span style={{ fontSize: 13, color: isBest ? C.accent : C.text }}>{storeName}</span>
                          {isBest && <Pill label="BEST" color={C.accent} bg="#2d6a4f" />}
                          {store.instacartOnly ? <Pill label="Instacart only" /> : <Pill label="Curbside ✓" color="#6ab87a" bg="#1a3020" />}
                        </div>
                        <div style={{ textAlign: "right" }}>
                          <div style={{ fontFamily: "'Playfair Display', serif", fontSize: 20, color: isBest ? C.accent : C.text }}>${displayTotal.toFixed(2)}</div>
                          {premium > 0 && <div style={{ fontSize: 10, color: "#c07050" }}>+${premium.toFixed(2)} via Instacart ({premiumPct}%)</div>}
                        </div>
                      </div>

                      {/* Column headers */}
                      <div style={{ display: "grid", gridTemplateColumns: "1fr 72px 80px", gap: 6, padding: "4px 0 6px", fontSize: 9, color: C.dim, letterSpacing: 1, textTransform: "uppercase", borderBottom: `1px solid ${C.border}` }}>
                        <span>Item</span>
                        <span style={{ textAlign: "right" }}>In-store</span>
                        <span style={{ textAlign: "right" }}>Instacart</span>
                      </div>

                      {store.items?.map((item, i) => (
                        <div key={i} style={{ display: "grid", gridTemplateColumns: "1fr 72px 80px", gap: 6, padding: "7px 0", borderBottom: `1px solid #111a12`, fontSize: 11, alignItems: "center" }}>
                          <div>
                            <span style={{ color: "#8aad8c" }}>{item.name}</span>
                            {item.brand && <span style={{ color: C.dim, marginLeft: 6, fontSize: 9 }}>{item.brand}</span>}
                            {item.deal && <span style={{ color: C.gold, marginLeft: 6 }}>🏷</span>}
                          </div>
                          <div style={{ textAlign: "right", color: C.muted }}>
                            {item.inStorePrice != null ? `$${item.inStorePrice.toFixed(2)}` : "—"}
                          </div>
                          <div style={{ textAlign: "right", color: item.instacartPrice > item.inStorePrice ? "#c07050" : C.muted }}>
                            {item.instacartPrice != null ? `$${item.instacartPrice.toFixed(2)}` : "—"}
                          </div>
                        </div>
                      ))}

                      <div style={{ display: "grid", gridTemplateColumns: "1fr 72px 80px", gap: 6, padding: "8px 0 2px", borderTop: `1px solid ${C.border}`, fontSize: 11 }}>
                        <span style={{ color: C.muted }}>Subtotal</span>
                        <span style={{ textAlign: "right", color: C.muted }}>${inT.toFixed(2)}</span>
                        <span style={{ textAlign: "right", color: C.orange }}>${inC.toFixed(2)}</span>
                      </div>
                      {store.instacartServiceFee > 0 && (
                        <div style={{ display: "grid", gridTemplateColumns: "1fr 72px 80px", gap: 6, padding: "4px 0", fontSize: 10 }}>
                          <span style={{ color: C.dim }}>+ service fee</span>
                          <span style={{ textAlign: "right", color: C.dim }}>—</span>
                          <span style={{ textAlign: "right", color: C.dim }}>+${store.instacartServiceFee.toFixed(2)}</span>
                        </div>
                      )}
                    </div>
                  );
                })}

                {results.insights?.length > 0 && (
                  <div style={{ padding: 14, background: C.card, border: `1px solid ${C.border}`, borderRadius: 10, marginTop: 8 }}>
                    <div style={{ fontSize: 9, color: C.muted, letterSpacing: 2, marginBottom: 8, textTransform: "uppercase" }}>Insights</div>
                    {results.insights.map((ins, i) => <div key={i} style={{ fontSize: 11, color: C.muted, padding: "4px 0" }}>→ {ins}</div>)}
                  </div>
                )}

                <div style={{ marginTop: 14, fontSize: 10, color: C.dim, textAlign: "center", lineHeight: 1.6 }}>{results.disclaimer}</div>

                <button onClick={() => { setResults(null); setTab("list"); }} style={{ marginTop: 16, width: "100%", background: "transparent", border: `1px solid ${C.border}`, borderRadius: 8, padding: 11, color: C.dim, cursor: "pointer", fontSize: 11, fontFamily: "inherit" }}>
                  ← New Search
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}