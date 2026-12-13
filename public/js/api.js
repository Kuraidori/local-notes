/**
 * REST client for Local Notes backend API.
 */

async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json", ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export const api = {
  getConfig() {
    return request("/api/config");
  },
  getTree() {
    return request("/api/vault/tree");
  },
  openVault(path) {
    return request("/api/vault/open", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  },
  pickNativeFolder() {
    return request("/api/vault/pick-native", {
      method: "POST",
      body: JSON.stringify({}),
    });
  },
  listFs(path = "") {
    const q = path ? `?path=${encodeURIComponent(path)}` : "";
    return request(`/api/fs/list${q}`);
  },
  getNote(path) {
    return request(`/api/vault/note?path=${encodeURIComponent(path)}`);
  },
  saveNote(path, content) {
    return request("/api/vault/note", {
      method: "PUT",
      body: JSON.stringify({ path, content }),
    });
  },
  createNote({ folder = "", title = "Untitled", content = "" }) {
    return request("/api/vault/note", {
      method: "POST",
      body: JSON.stringify({ folder, title, content }),
    });
  },
  createFolder({ parent = "", name = "New Folder" }) {
    return request("/api/vault/folder", {
      method: "POST",
      body: JSON.stringify({ parent, name }),
    });
  },
  renameItem(oldPath, newPath) {
    return request("/api/vault/rename", {
      method: "POST",
      body: JSON.stringify({ oldPath, newPath }),
    });
  },
  duplicateNote(path) {
    return request("/api/vault/duplicate", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  },
  deleteItem(path) {
    return request(`/api/vault/item?path=${encodeURIComponent(path)}`, {
      method: "DELETE",
    });
  },
  toggleFavorite(path) {
    return request("/api/vault/favorite", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  },
  search(query) {
    return request(`/api/vault/search?q=${encodeURIComponent(query)}`);
  },
  revealInFinder(path = "") {
    return request("/api/vault/reveal", {
      method: "POST",
      body: JSON.stringify({ path }),
    });
  },
  assetUrl(relPath) {
    return `/api/vault/asset?path=${encodeURIComponent(relPath)}`;
  },
};
