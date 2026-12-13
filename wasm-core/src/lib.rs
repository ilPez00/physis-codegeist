//! WASM wrapper around physis-core for the Physis Impact Forge app.
//!
//! Input  (JSON): { "files": [ { "path": "...", "content": "..." } ] }
//! Output (JSON): {
//!   "nodes": [ { "path", "coherence" } ],
//!   "edges": [ { "from", "to", "score" } ],   // k-NN over embeddings
//!   "count": { "nodes", "edges" }
//! }
//!
//! Everything here is Rust: embeddings, coherence scoring and the k-NN graph
//! are all physis-core. The JS side is only the Forge host glue.

use physis_core::core::PhysisCore;
use physis_core::embed::{RandomProjectionEmbedder, VectorEmbed};
use serde::Deserialize;
use serde_json::json;

#[derive(Deserialize)]
struct InFile {
    path: String,
    content: String,
}

#[derive(Deserialize)]
struct Input {
    files: Vec<InFile>,
}

fn cosine(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let (mut dot, mut na, mut nb) = (0.0f32, 0.0f32, 0.0f32);
    for i in 0..a.len() {
        dot += a[i] * b[i];
        na += a[i] * a[i];
        nb += b[i] * b[i];
    }
    if na == 0.0 || nb == 0.0 {
        return 0.0;
    }
    dot / (na.sqrt() * nb.sqrt())
}

/// Analyze a set of files: per-file coherence + a k-NN similarity graph.
#[wasm_bindgen::prelude::wasm_bindgen]
pub fn analyze(input_json: &str) -> String {
    let input: Input = match serde_json::from_str(input_json) {
        Ok(v) => v,
        Err(e) => return json!({ "error": e.to_string() }).to_string(),
    };
    if input.files.is_empty() {
        return json!({ "nodes": [], "edges": [], "count": { "nodes": 0, "edges": 0 } })
            .to_string();
    }

    let embedder = RandomProjectionEmbedder::new(384);
    let mut core = PhysisCore::new();

    for f in &input.files {
        let emb = embedder.embed(&f.content);
        core.register_node_vec_labeled(emb, Some(f.path.clone()));
    }

    // Collect (path, embedding) for k-NN; coherence from the core node.
    let mut rows: Vec<(String, Vec<f32>, f32)> = Vec::with_capacity(input.files.len());
    for n in core.nodes.values() {
        rows.push((
            n.label.clone().unwrap_or_default(),
            n.embedding.clone(),
            n.coherence_score,
        ));
    }

    const TOPK: usize = 3;
    let mut edges: Vec<(String, String, f32)> = Vec::new();
    let mut seen: std::collections::HashSet<(usize, usize)> = std::collections::HashSet::new();
    for i in 0..rows.len() {
        let mut scored: Vec<(usize, f32)> = (0..rows.len())
            .filter(|&j| j != i)
            .map(|j| (j, cosine(&rows[i].1, &rows[j].1)))
            .collect();
        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        for &(j, sim) in scored.iter().take(TOPK) {
            let key = if i < j { (i, j) } else { (j, i) };
            if seen.insert(key) {
                edges.push((rows[i].0.clone(), rows[j].0.clone(), sim));
            }
        }
    }

    let nodes: Vec<_> = rows
        .iter()
        .map(|(p, _, c)| json!({ "path": p, "coherence": c }))
        .collect();
    let edge_json: Vec<_> = edges
        .iter()
        .map(|(a, b, s)| json!({ "from": a, "to": b, "score": s }))
        .collect();

    json!({
        "nodes": nodes,
        "edges": edge_json,
        "count": { "nodes": rows.len(), "edges": edge_json.len() }
    })
    .to_string()
}
