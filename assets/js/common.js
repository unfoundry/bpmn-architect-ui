/**
 * ==============================================================================
 * BPMN ARCHITECT - COMMON UTILITIES & BOOTSTRAPPER
 * ==============================================================================
 * Shared across all distinct views:
 * - Library (/)
 * - Process Viewer (/view/)
 * - Process Editor (/edit/)
 * - Embeddable Viewer (/embed/)
 *
 * Responsibilities:
 * 1. URL Normalization: Strips `.html` extensions from the browser address bar.
 * 2. Configuration & User Info Loading: Fetches `config.json` and `userInfoUrl`.
 * 3. Dynamic Branding & User Pill Rendering.
 * ==============================================================================
 */

// 1. Immediately clean up URL if it ends with .html
(function cleanUrl() {
  try {
    const path = window.location.pathname;
    if (path.endsWith(".html")) {
      let clean = path.replace(/\.html$/, "");
      if (clean.endsWith("/index")) {
        clean = clean.replace(/\/index$/, "/");
      } else if (!clean.endsWith("/")) {
        clean += "/";
      }
      const newUrl = clean + window.location.search + window.location.hash;
      window.history.replaceState(null, "", newUrl);
    }
  } catch (e) {
    console.debug("[Common] URL cleanup bypassed:", e);
  }
})();

// Global namespace for BPMN Architect
window.BPMN_APP = {
  config: null,
  user: null,
  capabilities: {
    allow_private_diagrams: true,
    allow_final_locking: true,
    final_edit_policy: "author_or_admin",
    allow_user_delete: false,
  },

  /**
   * Resolves a relative path based on the current page's directory depth.
   */
  resolvePath(relativePath) {
    // If running in a subfolder like /view/ or /edit/, prefix with ../
    const path = window.location.pathname;
    const isSubdir = path.includes("/view") || path.includes("/edit") || path.includes("/embed");
    if (isSubdir && !relativePath.startsWith("/") && !relativePath.startsWith("http")) {
      return "../" + relativePath;
    }
    return relativePath;
  },

  /**
   * Loads `config.json` dynamically.
   */
  async loadConfig() {
    if (this.config) return this.config;
    try {
      const configUrl = this.resolvePath("config.json");
      const res = await fetch(configUrl);
      this.config = await res.json();
    } catch (e) {
      console.warn("[Common] Could not load config.json, using safe defaults:", e);
      this.config = {
        appName: "BPMN Architect",
        appSubtitle: "Collaborative Enterprise Process Modeler",
        endpoints: {
          serviceUrl: "http://127.0.0.1:8001",
          userInfoUrl: "assets/sample-data/user-info.json",
        },
      };
    }
    return this.config;
  },

  /**
   * Explains browser Local Network / Device Access permission before the first
   * API request so users understand why the browser may prompt them.
   */
  async ensureLocalNetworkConsent() {
    if (localStorage.getItem("bpmn_local_access_explained") === "1") return;
    const config = await this.loadConfig();
    const svcUrl = (config.endpoints && config.endpoints.serviceUrl) || "";
    const shouldPrompt = Boolean(
      (config.features && config.features.promptLocalNetworkNotice) ||
      /localhost|127\.0\.0\.1/i.test(svcUrl)
    );
    if (!shouldPrompt || typeof Swal === "undefined") return;

    await Swal.fire({
      icon: "info",
      title: "Local Service Connection",
      html: `
        <p class="small text-muted mb-2">
          BPMN Architect connects to the BPMN service (<code>${svcUrl || "local API"}</code>) to load diagrams, manage edit locks, and publish versions.
        </p>
        <p class="small text-muted mb-0">
          Your browser may ask for permission to access local network or device resources — please click <strong>Allow</strong> when prompted.
        </p>
      `,
      confirmButtonText: "Continue",
      confirmButtonColor: "#158cba",
    });
    localStorage.setItem("bpmn_local_access_explained", "1");
  },

  /**
   * Fetches the current logged in user information (prefers /api/identity, falls back to userInfoUrl).
   */
  async loadUser() {
    if (this.user) return this.user;
    await this.ensureLocalNetworkConsent();
    const config = await this.loadConfig();

    // 1. Try live service /api/identity if available
    if (typeof BPMNApiClient !== "undefined" && config.endpoints && config.endpoints.serviceUrl) {
      try {
        const tempClient = new BPMNApiClient(config);
        const identity = await tempClient.fetchIdentity();
        if (identity && identity.username) {
          this.user = {
            username: identity.username,
            name: identity.display_name || identity.username,
            email: identity.email || "",
            role: identity.role || "editor",
            is_admin: Boolean(identity.is_admin),
          };
          if (identity.capabilities) {
            this.capabilities = { ...this.capabilities, ...identity.capabilities };
          }
        }
      } catch (e) {
        console.debug("[Common] /api/identity lookup skipped:", e);
      }
    }

    // 2. Fallback to static userInfoUrl
    const userUrl = config.endpoints && config.endpoints.userInfoUrl;
    if (!this.user && userUrl) {
      try {
        const resolvedUserUrl = this.resolvePath(userUrl);
        const res = await fetch(resolvedUserUrl);
        if (res.ok) {
          this.user = await res.json();
        }
      } catch (e) {
        console.warn("[Common] Could not load user-info from URL:", e);
      }
    }

    if (!this.user) {
      this.user = {
        username: localStorage.getItem("bpmn_user") || "a.taylor",
        name: "Ashley",
        email: "ashley@enterprise.org",
        role: "editor",
        is_admin: false,
      };
    }

    // Persist active username for API client calls
    localStorage.setItem("bpmn_user", this.user.username);
    return this.user;
  },

  /**
   * Populates brand headers, title, and the user badge in the navbar.
   */
  async applyBrandingAndUser() {
    const config = await this.loadConfig();
    const user = await this.loadUser();

    // Brand Name & Subtitle
    const nameEl = document.getElementById("app-brand-name");
    const subEl = document.getElementById("app-brand-subtitle");
    if (nameEl) nameEl.innerText = config.appName || "BPMN Architect";
    if (subEl) subEl.innerText = config.appSubtitle || "Collaborative Process Modeler";

    // User Widget Pill
    const userContainer = document.getElementById("navbar-user-display");
    if (userContainer) {
      userContainer.innerHTML = `
        <div class="d-flex align-items-center gap-2 bg-light px-2 py-1 rounded border">
          <i class="bi bi-person-circle text-primary"></i>
          <span class="small fw-bold text-dark">${user.name || user.username}</span>
        </div>
      `;
    }
  },

  /**
   * Governance confirmation flow before entering Edit mode:
   * 1. Prompts "Edit this project?"
   * 2. If diagram is marked Final, checks authorization and prompts
   *    "This file has been marked as final, proceed?"
   */
  async confirmAndOpenEditor(meta, editUrl) {
    const first = await Swal.fire({
      title: "Edit this project?",
      text: meta && meta.friendly_name ? `Open "${meta.friendly_name}" in the Process Editor?` : "Open this project in the Process Editor?",
      icon: "question",
      showCancelButton: true,
      confirmButtonText: "Continue",
      cancelButtonText: "Cancel",
      confirmButtonColor: "#158cba",
    });
    if (!first.isConfirmed) return false;

    const hasPublished = Boolean(meta && (meta.latest_version || (meta.versions && meta.versions.length > 0)));
    if (meta && (meta.is_final || hasPublished)) {
      const user = await this.loadUser();
      const policy = (this.capabilities && this.capabilities.final_edit_policy) || "author_or_admin";
      const isAdmin = Boolean(user && (user.is_admin || user.role === "admin"));
      const isAuthor = Boolean(user && meta.author && user.username === meta.author);

      if (meta.is_final && ((policy === "admin_only" && !isAdmin) || (policy === "author_or_admin" && !isAdmin && !isAuthor))) {
        await Swal.fire({
          icon: "warning",
          title: "Marked as Final",
          text: "This diagram has been marked as Final. Only the author or an administrator may edit or re-open it.",
          confirmButtonColor: "#158cba",
        });
        return false;
      }

      const title = meta.is_final
        ? "This file has been marked as final, proceed?"
        : `Published version (${meta.latest_version}) exists — edit draft?`;
      const second = await Swal.fire({
        title,
        text: "Your changes will be saved as a draft until a new version is published.",
        icon: "warning",
        showCancelButton: true,
        confirmButtonText: "Yes, Proceed",
        cancelButtonText: "Cancel",
        confirmButtonColor: "#ff851b",
      });
      if (!second.isConfirmed) return false;
      try {
        sessionStorage.setItem(`bpmn_final_ack_${(meta.id || "").split("@")[0]}`, "1");
      } catch (_) {}
    }

    window.location.href = editUrl;
    return true;
  },

  /**
   * Wires up a collapsible sidebar that defaults to collapsed on smaller screens (<992px).
   */
  initCollapsibleSidebar(sidebarId, toggleBtnId, storageKey = "bpmn_sidebar_collapsed") {
    const sidebar = document.getElementById(sidebarId);
    const toggleBtn = document.getElementById(toggleBtnId);
    if (!sidebar) return;

    const isSmallScreen = window.innerWidth < 992;
    const saved = localStorage.getItem(storageKey);
    const shouldCollapse = isSmallScreen ? true : saved === "true";

    const applyState = (collapsed) => {
      sidebar.classList.toggle("collapsed", collapsed);
      if (toggleBtn) {
        toggleBtn.setAttribute("aria-expanded", String(!collapsed));
        const icon = toggleBtn.querySelector("i");
        if (icon) {
          icon.className = collapsed ? "bi bi-layout-sidebar" : "bi bi-layout-sidebar-inset";
        }
      }
      setTimeout(() => window.dispatchEvent(new Event("resize")), 260);
    };

    applyState(shouldCollapse);

    if (toggleBtn) {
      toggleBtn.addEventListener("click", () => {
        const nextCollapsed = !sidebar.classList.contains("collapsed");
        if (window.innerWidth >= 992) {
          localStorage.setItem(storageKey, String(nextCollapsed));
        }
        applyState(nextCollapsed);
      });
    }
  },

  /**
   * Single offline-created browser draft helpers (max 1 local-only diagram).
   */
  LOCAL_DRAFT_ID: "local_draft",

  getLocalDraftMeta() {
    try {
      const raw = localStorage.getItem("bpmn_local_draft_meta");
      return raw ? JSON.parse(raw) : null;
    } catch (_) {
      return null;
    }
  },

  saveLocalDraft(meta, xml = null) {
    const cleanMeta = {
      id: this.LOCAL_DRAFT_ID,
      friendly_name: (meta && meta.friendly_name) || "Offline Draft",
      project_name: (meta && meta.project_name) || "",
      project_description: (meta && meta.project_description) || "",
      folder_path: (meta && meta.folder_path) || "/",
      visibility: (meta && meta.visibility) || "public",
      author: (this.user && this.user.username) || localStorage.getItem("bpmn_user") || "local-user",
      updated_at: new Date().toISOString(),
      _isLocalOnly: true,
    };
    localStorage.setItem("bpmn_local_draft_meta", JSON.stringify(cleanMeta));
    if (typeof xml === "string") {
      localStorage.setItem(`bpmn_draft_${this.LOCAL_DRAFT_ID}`, xml);
    }
    return cleanMeta;
  },

  clearLocalDraft() {
    localStorage.removeItem("bpmn_local_draft_meta");
    localStorage.removeItem(`bpmn_draft_${this.LOCAL_DRAFT_ID}`);
  },

  /**
   * Formats an ISO date or timestamp into a friendly relative string (e.g. "5m ago", "2h ago", "yesterday", "3d ago").
   */
  timeAgo(dateInput) {
    if (!dateInput) return "-";
    const date = typeof dateInput === "object" ? dateInput : new Date(dateInput);
    if (isNaN(date.getTime())) return String(dateInput);

    const now = new Date();
    const diffSec = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffSec < 0) return "just now";
    if (diffSec < 45) return "just now";
    if (diffSec < 90) return "1m ago";

    const minutes = Math.floor(diffSec / 60);
    if (minutes < 60) return `${minutes}m ago`;

    const hours = Math.floor(minutes / 60);
    if (hours === 1) return "1h ago";
    if (hours < 24) return `${hours}h ago`;

    const days = Math.floor(hours / 24);
    if (days === 1) return "yesterday";
    if (days < 30) return `${days}d ago`;

    const months = Math.floor(days / 30);
    if (months === 1) return "1mo ago";
    if (months < 12) return `${months}mo ago`;

    const years = Math.floor(days / 365);
    return `${years}y ago`;
  },

  /**
   * Helper to parse query parameter from current URL.
   */
  getQueryParam(name) {
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(name);
  },

  /**
   * Helper to construct clean links between pages.
   */
  getPageUrl(page, id = null) {
    let base = "";
    const path = window.location.pathname;
    const isSubdir = path.includes("/view") || path.includes("/edit") || path.includes("/embed");

    if (page === "library") {
      base = isSubdir ? "../" : "./";
      return base;
    }

    base = isSubdir ? `../${page}/` : `${page}/`;
    if (id) {
      base += `?id=${encodeURIComponent(id)}`;
    }
    return base;
  },

  /**
   * Retrieves lightweight recent diagrams manifest from localStorage.
   * Does NOT store XML payloads, only card metadata.
   */
  getRecentDiagrams() {
    try {
      return JSON.parse(localStorage.getItem("bpmn_recent_diagrams") || "[]");
    } catch (e) {
      return [];
    }
  },

  /**
   * Records or updates a diagram card summary in the user's personal recents list.
   */
  recordRecentDiagram(item) {
    if (!item || !item.id) return;
    try {
      let recents = this.getRecentDiagrams();
      // Remove any existing entry for this diagram ID
      recents = recents.filter(d => d.id !== item.id);
      // Prepend fresh record
      recents.unshift({
        id: item.id,
        friendly_name: item.friendly_name || item.id,
        project_name: item.project_name || "",
        author: item.author || "Unknown",
        last_visited: Date.now(),
        has_svg: item.has_svg !== false
      });
      // Cap at 40 recent items
      if (recents.length > 40) recents = recents.slice(0, 40);
      localStorage.setItem("bpmn_recent_diagrams", JSON.stringify(recents));
    } catch (e) {
      console.warn("[Common] Could not update recent diagrams:", e);
    }
  },

  /**
   * Removes a specific diagram from the user's personal recents list.
   */
  removeRecentDiagram(id) {
    try {
      let recents = this.getRecentDiagrams().filter(d => d.id !== id);
      localStorage.setItem("bpmn_recent_diagrams", JSON.stringify(recents));
      return recents;
    } catch (e) {
      return [];
    }
  },
};

// Auto-run branding when DOM is ready
document.addEventListener("DOMContentLoaded", () => {
  window.BPMN_APP.applyBrandingAndUser();
});

