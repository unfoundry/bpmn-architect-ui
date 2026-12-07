/**
 * ==============================================================================
 * BPMN ARCHITECT - CANVAS & BPMN.IO ENHANCEMENTS MODULE
 * ==============================================================================
 * Modular extensions for bpmn-js (Modeler & NavigatedViewer):
 * 1. ExtendedPaletteProvider : Populates bpmn.io's native .djs-palette with
 *    User Task, Service Task, Parallel Gateway, Comment, Auto-Route & Line Jumps.
 * 2. ColorContextPadProvider : Adds NHS-friendly color swatches to Swimlanes,
 *    Pools, Tasks, and Gateways via bpmn.io's native Context Pad.
 * 3. relayoutAllConnections  : Redraws/snaps all connections cleanly.
 * 4. LineJumpRenderer        : Electrical-diagram style bridge arcs at crossings.
 * 5. HoverFlowHighlighter    : DrawDB-style CSS dashed flow animation on hover.
 * ==============================================================================
 */

(function (global) {
  "use strict";

  const NHS_COLOR_SWATCHES = [
    { name: "Default", fill: undefined, stroke: undefined, preview: "#ffffff", border: "#495057" },
    { name: "NHS Blue", fill: "#e8f4fc", stroke: "#005eb8", preview: "#e8f4fc", border: "#005eb8" },
    { name: "Teal", fill: "#e6f7f5", stroke: "#007f7b", preview: "#e6f7f5", border: "#007f7b" },
    { name: "Mint", fill: "#eaf7ec", stroke: "#007f3b", preview: "#eaf7ec", border: "#007f3b" },
    { name: "Amber", fill: "#fff8e1", stroke: "#d97706", preview: "#fff8e1", border: "#d97706" },
    { name: "Coral", fill: "#fdecec", stroke: "#da291c", preview: "#fdecec", border: "#da291c" },
    { name: "Lavender", fill: "#f3eefc", stroke: "#6f42c1", preview: "#f3eefc", border: "#6f42c1" },
    { name: "Slate", fill: "#f1f5f9", stroke: "#475569", preview: "#f1f5f9", border: "#475569" },
  ];

  const BLOCK_CATALOG = [
    { type: "bpmn:StartEvent", name: "Start Event", category: "Events", icon: "bpmn-icon-start-event-none", desc: "Marks the beginning of a process" },
    { type: "bpmn:EndEvent", name: "End Event", category: "Events", icon: "bpmn-icon-end-event-none", desc: "Marks the completion of a process" },
    { type: "bpmn:IntermediateThrowEvent", name: "Intermediate Event", category: "Events", icon: "bpmn-icon-intermediate-event-none", desc: "Intermediate step or milestone" },
    { type: "bpmn:UserTask", name: "User Task", category: "Tasks", icon: "bpmn-icon-user-task", defaultName: "User Task", desc: "Human / staff interactive task" },
    { type: "bpmn:ServiceTask", name: "Service Task", category: "Tasks", icon: "bpmn-icon-service-task", defaultName: "Service Task", desc: "Automated API or system call" },
    { type: "bpmn:ManualTask", name: "Manual Task", category: "Tasks", icon: "bpmn-icon-manual-task", defaultName: "Manual Task", desc: "Offline physical or manual step" },
    { type: "bpmn:ScriptTask", name: "Script Task", category: "Tasks", icon: "bpmn-icon-script-task", defaultName: "Script Task", desc: "Automated script execution" },
    { type: "bpmn:BusinessRuleTask", name: "Business Rule Task", category: "Tasks", icon: "bpmn-icon-business-rule-task", defaultName: "Rule Evaluation", desc: "Decision or policy evaluation" },
    { type: "bpmn:CallActivity", name: "Call Activity", category: "Sub-Processes", icon: "bpmn-icon-call-activity", defaultName: "Call Process", desc: "Invokes a reusable global process" },
    { type: "bpmn:SubProcess", name: "Collapsed Sub-Process", category: "Sub-Processes", icon: "bpmn-icon-subprocess-collapsed", defaultName: "Sub-Process", isExpanded: false, desc: "Encapsulated collapsed sub-process" },
    { type: "bpmn:SubProcess", name: "Expanded Sub-Process", category: "Sub-Processes", icon: "bpmn-icon-subprocess-expanded", defaultName: "Sub-Process", isExpanded: true, desc: "Inline expanded sub-process container" },
    { type: "bpmn:ExclusiveGateway", name: "Exclusive Gateway (XOR)", category: "Gateways", icon: "bpmn-icon-gateway-xor", desc: "Single-path conditional branch" },
    { type: "bpmn:ParallelGateway", name: "Parallel Gateway (AND)", category: "Gateways", icon: "bpmn-icon-gateway-parallel", desc: "Fork or join parallel branches" },
    { type: "bpmn:InclusiveGateway", name: "Inclusive Gateway (OR)", category: "Gateways", icon: "bpmn-icon-gateway-or", desc: "Multi-path conditional branch" },
    { type: "bpmn:TextAnnotation", name: "Comment / Annotation", category: "Artifacts", icon: "bpmn-icon-text-annotation", defaultName: "Note", desc: "Documentation or review note" },
    { type: "bpmn:DataObjectReference", name: "Data Object", category: "Artifacts", icon: "bpmn-icon-data-object", defaultName: "Document", desc: "Clinical or business artifact" },
    { type: "bpmn:Participant", name: "Swimlane Pool", category: "Containers", icon: "bpmn-icon-participant", defaultName: "Department Pool", desc: "Organizational pool / swimlane" },
  ];

  // ---------------------------------------------------------------------------
  // 1. AUTO-LINE CONNECTION RE-LAYOUT
  // ---------------------------------------------------------------------------
  function relayoutAllConnections(modeler) {
    if (!modeler) return 0;
    const elementRegistry = modeler.get("elementRegistry");
    const modeling = modeler.get("modeling");
    const connections = elementRegistry.filter(
      (el) => el.waypoints && el.source && el.target
    );
    if (!connections.length) return 0;

    connections.forEach((conn) => {
      try {
        modeling.layoutConnection(conn);
      } catch (e) {
        console.debug("[Enhancements] Skipped layout for connection:", conn.id, e);
      }
    });
    return connections.length;
  }

  // ---------------------------------------------------------------------------
  // 2. ELECTRICAL-STYLE LINE JUMP ("BLIP") RENDERER
  // ---------------------------------------------------------------------------
  function segmentIntersection(p1, p2, p3, p4) {
    const denom = (p4.y - p3.y) * (p2.x - p1.x) - (p4.x - p3.x) * (p2.y - p1.y);
    if (Math.abs(denom) < 1e-6) return null;

    const ua = ((p4.x - p3.x) * (p1.y - p3.y) - (p4.y - p3.y) * (p1.x - p3.x)) / denom;
    const ub = ((p2.x - p1.x) * (p1.y - p3.y) - (p2.y - p1.y) * (p1.x - p3.x)) / denom;

    // Strict interior crossing (avoid endpoints / shared nodes)
    if (ua > 0.04 && ua < 0.96 && ub > 0.04 && ub < 0.96) {
      return {
        x: p1.x + ua * (p2.x - p1.x),
        y: p1.y + ua * (p2.y - p1.y),
        t: ua,
      };
    }
    return null;
  }

  function buildPathWithJumps(waypoints, jumpsBySeg, jumpRadius = 6) {
    if (!waypoints || waypoints.length < 2) return "";
    let d = `M ${waypoints[0].x},${waypoints[0].y}`;

    for (let i = 0; i < waypoints.length - 1; i++) {
      const a = waypoints[i];
      const b = waypoints[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      const jumps = (jumpsBySeg[i] || []).slice().sort((j1, j2) => j1.t - j2.t);

      if (!jumps.length || len < jumpRadius * 3) {
        d += ` L ${b.x},${b.y}`;
        continue;
      }

      const ux = dx / len;
      const uy = dy / len;
      let lastT = 0;

      for (const j of jumps) {
        const halfT = jumpRadius / len;
        const startT = Math.max(lastT + 0.001, j.t - halfT);
        const endT = Math.min(0.999, j.t + halfT);
        if (endT <= startT) continue;

        const sx = a.x + ux * (startT * len);
        const sy = a.y + uy * (startT * len);
        const ex = a.x + ux * (endT * len);
        const ey = a.y + uy * (endT * len);

        d += ` L ${sx.toFixed(2)},${sy.toFixed(2)}`;
        d += ` A ${jumpRadius},${jumpRadius} 0 0,1 ${ex.toFixed(2)},${ey.toFixed(2)}`;
        lastT = endT;
      }
      d += ` L ${b.x},${b.y}`;
    }
    return d;
  }

  function attachLineJumpRenderer(diagramInstance) {
    if (!diagramInstance) return;
    const eventBus = diagramInstance.get("eventBus");
    const elementRegistry = diagramInstance.get("elementRegistry");

    let enabled = localStorage.getItem("bpmn_line_jumps") !== "false";
    let timer = null;

    const renderJumps = () => {
      const connections = elementRegistry.filter((el) => el.waypoints && el.waypoints.length >= 2);
      if (!enabled) {
        connections.forEach((conn) => {
          const gfx = elementRegistry.getGraphics(conn);
          const path = gfx && gfx.querySelector(".djs-visual > path");
          if (path && path.dataset.origD) {
            path.setAttribute("d", path.dataset.origD);
          }
        });
        return;
      }

      // Compute intersections: connection with higher index (drawn on top) or more horizontal jumps over lower
      const jumpsMap = new Map();
      for (let i = 0; i < connections.length; i++) {
        for (let j = i + 1; j < connections.length; j++) {
          const c1 = connections[i];
          const c2 = connections[j];
          const wp1 = c1.waypoints;
          const wp2 = c2.waypoints;

          for (let s1 = 0; s1 < wp1.length - 1; s1++) {
            for (let s2 = 0; s2 < wp2.length - 1; s2++) {
              const hit = segmentIntersection(wp1[s1], wp1[s1 + 1], wp2[s2], wp2[s2 + 1]);
              if (!hit) continue;

              // Prefer horizontal segment to jump over vertical; otherwise later connection jumps
              const dx1 = Math.abs(wp1[s1 + 1].x - wp1[s1].x);
              const dy1 = Math.abs(wp1[s1 + 1].y - wp1[s1].y);
              const dx2 = Math.abs(wp2[s2 + 1].x - wp2[s2].x);
              const dy2 = Math.abs(wp2[s2 + 1].y - wp2[s2].y);
              const c1MoreHoriz = dx1 >= dy1 && dy2 > dx2;

              if (c1MoreHoriz) {
                if (!jumpsMap.has(c1.id)) jumpsMap.set(c1.id, {});
                const segs = jumpsMap.get(c1.id);
                if (!segs[s1]) segs[s1] = [];
                segs[s1].push({ t: hit.t });
              } else {
                const hit2 = segmentIntersection(wp2[s2], wp2[s2 + 1], wp1[s1], wp1[s1 + 1]);
                if (!jumpsMap.has(c2.id)) jumpsMap.set(c2.id, {});
                const segs = jumpsMap.get(c2.id);
                if (!segs[s2]) segs[s2] = [];
                segs[s2].push({ t: hit2 ? hit2.t : 0.5 });
              }
            }
          }
        }
      }

      connections.forEach((conn) => {
        const gfx = elementRegistry.getGraphics(conn);
        const path = gfx && gfx.querySelector(".djs-visual > path");
        if (!path) return;
        if (!path.dataset.origD) {
          path.dataset.origD = path.getAttribute("d") || "";
        }
        const segJumps = jumpsMap.get(conn.id);
        if (segJumps) {
          path.setAttribute("d", buildPathWithJumps(conn.waypoints, segJumps));
        } else {
          const cleanD = buildPathWithJumps(conn.waypoints, {});
          if (cleanD) path.setAttribute("d", cleanD);
        }
      });
    };

    const scheduleRender = () => {
      clearTimeout(timer);
      timer = setTimeout(renderJumps, 75);
    };

    eventBus.on("import.done", scheduleRender);
    eventBus.on("elements.changed", scheduleRender);
    eventBus.on("commandStack.changed", scheduleRender);

    return {
      isEnabled: () => enabled,
      toggle: () => {
        enabled = !enabled;
        localStorage.setItem("bpmn_line_jumps", String(enabled));
        renderJumps();
        return enabled;
      },
      refresh: renderJumps,
    };
  }

  // ---------------------------------------------------------------------------
  // 3. DRAWDB-STYLE HOVER FLOW ANIMATION
  // ---------------------------------------------------------------------------
  function attachHoverFlowAnimation(diagramInstance) {
    if (!diagramInstance) return;
    const eventBus = diagramInstance.get("eventBus");
    const canvas = diagramInstance.get("canvas");
    let highlighted = [];

    const clearHighlights = () => {
      highlighted.forEach((id) => {
        try {
          canvas.removeMarker(id, "djs-flow-active");
        } catch (_) {}
      });
      highlighted = [];
    };

    eventBus.on("element.hover", (event) => {
      clearHighlights();
      const el = event.element;
      if (!el || el.type === "bpmn:Process" || el.type === "bpmn:Collaboration") return;

      if (el.waypoints) {
        canvas.addMarker(el.id, "djs-flow-active");
        highlighted.push(el.id);
      } else {
        const conns = [].concat(el.outgoing || [], el.incoming || []);
        conns.forEach((conn) => {
          if (conn && conn.id) {
            canvas.addMarker(conn.id, "djs-flow-active");
            highlighted.push(conn.id);
          }
        });
      }
    });

    eventBus.on("element.out", clearHighlights);
  }

  // ---------------------------------------------------------------------------
  // 4. NATIVE BPMN.IO PALETTE PROVIDER (Replaces separate Quick Tools sidebar)
  // ---------------------------------------------------------------------------
  function ExtendedPaletteProvider(palette, create, elementFactory, bpmnFactory, modeling, elementRegistry, selection, canvas) {
    this._create = create;
    this._elementFactory = elementFactory;
    this._bpmnFactory = bpmnFactory;
    this._modeling = modeling;
    this._elementRegistry = elementRegistry;
    this._selection = selection;
    this._canvas = canvas;
    palette.registerProvider(this);
  }

  ExtendedPaletteProvider.$inject = [
    "palette",
    "create",
    "elementFactory",
    "bpmnFactory",
    "modeling",
    "elementRegistry",
    "selection",
    "canvas",
  ];

  ExtendedPaletteProvider.prototype.getPaletteEntries = function () {
    const create = this._create;
    const elementFactory = this._elementFactory;
    const bpmnFactory = this._bpmnFactory;
    const modeling = this._modeling;
    const elementRegistry = this._elementRegistry;
    const selection = this._selection;
    const canvas = this._canvas;

    function createShapeAction(type, group, className, title, name, isExpanded) {
      function startCreate(event) {
        const options = { type };
        if (typeof isExpanded === "boolean") {
          options.isExpanded = isExpanded;
        }
        if (name) {
          options.businessObject = bpmnFactory.create(type, { name });
        }
        const shape = elementFactory.createShape(options);
        create.start(event, shape);
      }
      return {
        group,
        className,
        title,
        action: { dragstart: startCreate, click: startCreate },
      };
    }

    return {
      "extended-separator": {
        group: "extended",
        separator: true,
      },
      "create.user-task": createShapeAction(
        "bpmn:UserTask",
        "extended",
        "bpmn-icon-user-task",
        "Create User Task",
        "User Task"
      ),
      "create.service-task": createShapeAction(
        "bpmn:ServiceTask",
        "extended",
        "bpmn-icon-service-task",
        "Create Service Task",
        "Service Task"
      ),
      "create.parallel-gateway": createShapeAction(
        "bpmn:ParallelGateway",
        "extended",
        "bpmn-icon-gateway-parallel",
        "Create Parallel Gateway"
      ),
      "create.collapsed-subprocess": createShapeAction(
        "bpmn:SubProcess",
        "extended",
        "bpmn-icon-subprocess-collapsed",
        "Create Collapsed Sub-Process",
        "Sub-Process",
        false
      ),
      "create.text-annotation": createShapeAction(
        "bpmn:TextAnnotation",
        "extended",
        "bpmn-icon-text-annotation",
        "Add Comment / Text Annotation"
      ),
      "tool.search-blocks": {
        group: "extended",
        className: "bi bi-search bpmn-arch-palette-icon",
        title: "Search Blocks (Ctrl+K)",
        action: {
          click: function () {
            if (typeof global.BPMNEnhancementsCallbacks?.onOpenBlockSearch === "function") {
              global.BPMNEnhancementsCallbacks.onOpenBlockSearch();
            }
          },
        },
      },
      "tool.insert-pattern": {
        group: "extended",
        className: "bi bi-puzzle-fill bpmn-arch-palette-icon",
        title: "Add Layout",
        action: {
          click: function () {
            if (typeof global.BPMNEnhancementsCallbacks?.onOpenPatterns === "function") {
              global.BPMNEnhancementsCallbacks.onOpenPatterns();
            }
          },
        },
      },
      "tool.relayout-lines": {
        group: "extended",
        className: "bi bi-diagram-3-fill bpmn-arch-palette-icon",
        title: "Auto-Route All Connections (Redraw Lines)",
        action: {
          click: function () {
            const conns = elementRegistry.filter((el) => el.waypoints && el.source && el.target);
            conns.forEach((conn) => {
              try {
                modeling.layoutConnection(conn);
              } catch (_) {}
            });
          },
        },
      },
      "tool.toggle-line-jumps": {
        group: "extended",
        className: "bi bi-bezier2 bpmn-arch-palette-icon",
        title: "Toggle Overlap Line Jumps (Bridge Arcs)",
        action: {
          click: function () {
            const controller = canvas._container && canvas._container._lineJumpController;
            if (controller) {
              controller.toggle();
            }
          },
        },
      },
    };
  };

  // ---------------------------------------------------------------------------
  // 5. COLOURED SWIMLANES & ELEMENTS CONTEXT PAD
  // ---------------------------------------------------------------------------
  let activeColorMenu = null;

  function closeColorMenu() {
    if (activeColorMenu && activeColorMenu.parentNode) {
      activeColorMenu.parentNode.removeChild(activeColorMenu);
    }
    activeColorMenu = null;
  }

  document.addEventListener("click", (e) => {
    if (activeColorMenu && !activeColorMenu.contains(e.target) && !e.target.closest(".bpmn-arch-color-pad")) {
      closeColorMenu();
    }
  });

  function showColorPopover(anchorEvent, element, modeling) {
    closeColorMenu();
    const menu = document.createElement("div");
    menu.className = "bpmn-color-popover shadow-sm";

    const title = document.createElement("div");
    title.className = "bpmn-color-popover-title";
    title.textContent = "Element / Swimlane Colour";
    menu.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "bpmn-color-grid";

    NHS_COLOR_SWATCHES.forEach((swatch) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "bpmn-color-swatch";
      btn.title = swatch.name;
      btn.style.backgroundColor = swatch.preview;
      btn.style.borderColor = swatch.border;
      btn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        try {
          modeling.setColor([element], {
            fill: swatch.fill,
            stroke: swatch.stroke,
          });
        } catch (err) {
          console.warn("[Enhancements] setColor failed:", err);
        }
        closeColorMenu();
      });
      grid.appendChild(btn);
    });

    menu.appendChild(grid);
    document.body.appendChild(menu);

    const x = Math.min((anchorEvent.clientX || 200) + 12, window.innerWidth - 210);
    const y = Math.min((anchorEvent.clientY || 200) + 12, window.innerHeight - 130);
    menu.style.left = `${x}px`;
    menu.style.top = `${y}px`;
    activeColorMenu = menu;
  }

  function ColorContextPadProvider(contextPad, modeling) {
    this._modeling = modeling;
    contextPad.registerProvider(this);
  }

  ColorContextPadProvider.$inject = ["contextPad", "modeling"];

  ColorContextPadProvider.prototype.getContextPadEntries = function (element) {
    const modeling = this._modeling;
    if (!element || element.type === "label" || element.waypoints) {
      return {};
    }

    return {
      "set-element-color": {
        group: "edit",
        className: "bi bi-palette-fill bpmn-arch-color-pad",
        title: "Set Swimlane / Element Colour",
        action: {
          click: function (event) {
            showColorPopover(event, element, modeling);
          },
        },
      },
    };
  };

  // ---------------------------------------------------------------------------
  // 6. CUSTOM RIGHT-CLICK CONTEXT MENU (Rename, Copy, Cut, Paste, Z-Order, Delete)
  // ---------------------------------------------------------------------------
  let activeContextMenu = null;

  function closeContextMenu() {
    if (activeContextMenu && activeContextMenu.parentNode) {
      activeContextMenu.parentNode.removeChild(activeContextMenu);
    }
    activeContextMenu = null;
  }

  document.addEventListener("click", (e) => {
    if (activeContextMenu && !activeContextMenu.contains(e.target)) {
      closeContextMenu();
    }
  });

  function attachCustomContextMenu(modeler) {
    if (!modeler) return;
    const canvas = modeler.get("canvas");
    const elementRegistry = modeler.get("elementRegistry");
    const selection = modeler.get("selection");
    const modeling = modeler.get("modeling");
    const copyPaste = modeler.get("copyPaste");
    const directEditing = modeler.get("directEditing");
    const container = canvas.getContainer();

    container.addEventListener("contextmenu", (ev) => {
      ev.preventDefault();
      closeColorMenu();
      closeContextMenu();

      const elNode = ev.target && ev.target.closest("[data-element-id]");
      const elId = elNode && elNode.getAttribute("data-element-id");
      const element = elId ? elementRegistry.get(elId) : canvas.getRootElement();
      const rootEl = canvas.getRootElement();
      const isRoot = !element || element === rootEl;

      if (!isRoot) {
        const currentSel = selection.get();
        if (!currentSel.includes(element)) {
          selection.select(element);
        }
      }

      const selected = selection.get().filter((el) => el !== rootEl);
      const hasSel = selected.length > 0;

      const menu = document.createElement("div");
      menu.className = "bpmn-context-menu shadow";

      const addItem = (icon, label, disabled, onClick, danger = false) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = `bpmn-context-item${danger ? " text-danger" : ""}`;
        btn.disabled = Boolean(disabled);
        btn.innerHTML = `<i class="bi ${icon}"></i><span>${label}</span>`;
        btn.addEventListener("click", () => {
          closeContextMenu();
          onClick();
        });
        menu.appendChild(btn);
      };

      const addDivider = () => {
        const hr = document.createElement("div");
        hr.className = "bpmn-context-divider";
        menu.appendChild(hr);
      };

      addItem("bi-pencil", "Rename", !hasSel, () => {
        try {
          directEditing.activate(selected[0]);
        } catch (e) {
          console.debug("[ContextMenu] Rename unavailable:", e);
        }
      });

      addItem("bi-files", "Copy", !hasSel, () => {
        copyPaste.copy(selected);
      });

      addItem("bi-scissors", "Cut", !hasSel, () => {
        copyPaste.copy(selected);
        modeling.removeElements(selected);
      });

      addItem("bi-clipboard-check", "Paste", false, () => {
        const rect = container.getBoundingClientRect();
        const vb = canvas.viewbox();
        const pt = {
          x: Math.round(vb.x + (ev.clientX - rect.left) / vb.scale),
          y: Math.round(vb.y + (ev.clientY - rect.top) / vb.scale),
        };
        try {
          copyPaste.paste({ element: rootEl, point: pt });
        } catch (e) {
          console.debug("[ContextMenu] Nothing to paste:", e);
        }
      });

      addItem("bi-front", "Bring to front", !hasSel, () => {
        selected.forEach((el) => {
          const gfx = elementRegistry.getGraphics(el);
          if (gfx && gfx.parentNode) gfx.parentNode.appendChild(gfx);
        });
      });

      addItem("bi-back", "Send to back", !hasSel, () => {
        selected.forEach((el) => {
          const gfx = elementRegistry.getGraphics(el);
          if (gfx && gfx.parentNode && gfx.parentNode.firstChild) {
            gfx.parentNode.insertBefore(gfx, gfx.parentNode.firstChild);
          }
        });
      });

      addDivider();

      addItem("bi-trash", "Delete", !hasSel, () => {
        modeling.removeElements(selected);
      }, true);

      document.body.appendChild(menu);
      const x = Math.min(ev.clientX, window.innerWidth - 190);
      const y = Math.min(ev.clientY, window.innerHeight - 270);
      menu.style.left = `${x}px`;
      menu.style.top = `${y}px`;
      activeContextMenu = menu;
    });
  }

  // ---------------------------------------------------------------------------
  // 7. INSERT TEMPLATE / PATTERN TO THE SIDE (NON-DESTRUCTIVE)
  // ---------------------------------------------------------------------------
  async function insertTemplatePattern(modeler, xmlString) {
    if (!modeler || !xmlString) return 0;
    const moddle = modeler.get("moddle");
    const elementRegistry = modeler.get("elementRegistry");
    const elementFactory = modeler.get("elementFactory");
    const bpmnFactory = modeler.get("bpmnFactory");
    const modeling = modeler.get("modeling");
    const canvas = modeler.get("canvas");
    const selection = modeler.get("selection");
    const rootEl = canvas.getRootElement();

    const parsed = await moddle.fromXML(xmlString);
    const definitions = parsed.rootElement;
    const processes = (definitions.rootElements || []).filter((r) => r.$type === "bpmn:Process");
    if (!processes.length) return 0;

    const diagram = (definitions.diagrams || [])[0];
    const planeElements = (diagram && diagram.plane && diagram.plane.planeElement) || [];
    const boundsById = {};
    let tplMinX = Infinity;
    let tplMinY = Infinity;

    planeElements.forEach((pe) => {
      if (pe.bpmnElement && pe.bounds) {
        boundsById[pe.bpmnElement.id] = pe.bounds;
        tplMinX = Math.min(tplMinX, pe.bounds.x);
        tplMinY = Math.min(tplMinY, pe.bounds.y);
      }
    });

    if (!isFinite(tplMinX)) {
      tplMinX = 150;
      tplMinY = 100;
    }

    // Compute right-side offset from existing canvas elements so nothing is overwritten
    const existingShapes = elementRegistry.filter(
      (el) => el !== rootEl && !el.waypoints && el.type !== "label" && typeof el.x === "number"
    );
    let offsetX = 0;
    let offsetY = 0;
    if (existingShapes.length > 0) {
      let maxX = -Infinity;
      let minY = Infinity;
      existingShapes.forEach((el) => {
        maxX = Math.max(maxX, el.x + (el.width || 0));
        minY = Math.min(minY, el.y);
      });
      offsetX = maxX + 110 - tplMinX;
      offsetY = minY - tplMinY;
    }

    const shapeMap = {};
    const createdShapes = [];
    const flowElements = processes[0].flowElements || [];

    // Pass 1: Create all node shapes
    flowElements.forEach((fe) => {
      if (fe.$type === "bpmn:SequenceFlow" || fe.$type === "bpmn:Association") return;
      const b = boundsById[fe.id] || { x: tplMinX + createdShapes.length * 140, y: tplMinY, width: 100, height: 80 };
      const attrs = {};
      if (fe.name) attrs.name = fe.name;
      if (fe.text) attrs.text = fe.text;

      const bo = bpmnFactory.create(fe.$type, attrs);
      const shape = elementFactory.createShape({
        type: fe.$type,
        businessObject: bo,
        width: b.width,
        height: b.height,
      });
      const center = {
        x: Math.round(b.x + offsetX + b.width / 2),
        y: Math.round(b.y + offsetY + b.height / 2),
      };
      const placed = modeling.createShape(shape, center, rootEl);
      shapeMap[fe.id] = placed;
      createdShapes.push(placed);
    });

    // Pass 2: Connect sequence flows
    flowElements.forEach((fe) => {
      if (fe.$type !== "bpmn:SequenceFlow") return;
      const src = fe.sourceRef && shapeMap[fe.sourceRef.id];
      const tgt = fe.targetRef && shapeMap[fe.targetRef.id];
      if (!src || !tgt) return;

      const connAttrs = { type: "bpmn:SequenceFlow" };
      if (fe.name) {
        connAttrs.businessObject = bpmnFactory.create("bpmn:SequenceFlow", { name: fe.name });
      }
      modeling.connect(src, tgt, connAttrs);
    });

    if (createdShapes.length > 0) {
      selection.select(createdShapes);
      canvas.zoom("fit-viewport", "auto");
    }
    return createdShapes.length;
  }

  // ---------------------------------------------------------------------------
  // 8. REAL-TIME BPMN VALIDATION ENGINE
  // ---------------------------------------------------------------------------
  function validateBpmnModel(modeler) {
    if (!modeler) return [];
    const elementRegistry = modeler.get("elementRegistry");
    const issues = [];
    const elements = elementRegistry.getAll();

    const startEvents = elements.filter((el) => el.type === "bpmn:StartEvent");
    const endEvents = elements.filter((el) => el.type === "bpmn:EndEvent");

    if (startEvents.length === 0) {
      issues.push({
        severity: "warning",
        elementId: null,
        elementName: "Process",
        message: "Process has no Start Event.",
      });
    }
    if (endEvents.length === 0) {
      issues.push({
        severity: "warning",
        elementId: null,
        elementName: "Process",
        message: "Process has no End Event.",
      });
    }

    const ignorableTypes = new Set([
      "bpmn:Process",
      "bpmn:Collaboration",
      "bpmn:Participant",
      "bpmn:Lane",
      "bpmn:TextAnnotation",
      "bpmn:DataObjectReference",
      "bpmn:DataStoreReference",
      "label",
    ]);

    elements.forEach((el) => {
      if (el.waypoints || ignorableTypes.has(el.type)) return;
      const name = (el.businessObject && el.businessObject.name) || el.id;
      const inc = (el.incoming || []).filter((c) => c.type === "bpmn:SequenceFlow").length;
      const out = (el.outgoing || []).filter((c) => c.type === "bpmn:SequenceFlow").length;

      if (inc === 0 && out === 0) {
        issues.push({
          severity: "warning",
          elementId: el.id,
          elementName: name,
          message: `Disconnected element "${name}" has no incoming or outgoing flows.`,
        });
      } else {
        if (el.type !== "bpmn:StartEvent" && inc === 0) {
          issues.push({
            severity: "warning",
            elementId: el.id,
            elementName: name,
            message: `"${name}" has no incoming sequence flow.`,
          });
        }
        if (el.type !== "bpmn:EndEvent" && out === 0) {
          issues.push({
            severity: "warning",
            elementId: el.id,
            elementName: name,
            message: `"${name}" has no outgoing sequence flow.`,
          });
        }
      }

      if (el.type.endsWith("Task") && !(el.businessObject && el.businessObject.name && el.businessObject.name.trim())) {
        issues.push({
          severity: "info",
          elementId: el.id,
          elementName: el.id,
          message: `Task (${el.id}) is missing a descriptive label.`,
        });
      }
    });

    return issues;
  }

  // Export bundle
  global.BPMNEnhancementsCallbacks = global.BPMNEnhancementsCallbacks || {};
  global.BPMNEnhancements = {
    BLOCK_CATALOG,
    NHS_COLOR_SWATCHES,
    additionalModelerModules: [
      {
        __init__: ["extendedPaletteProvider", "colorContextPadProvider"],
        extendedPaletteProvider: ["type", ExtendedPaletteProvider],
        colorContextPadProvider: ["type", ColorContextPadProvider],
      },
    ],
    relayoutAllConnections,
    attachLineJumpRenderer,
    attachHoverFlowAnimation,
    attachCustomContextMenu,
    insertTemplatePattern,
    validateBpmnModel,
  };
})(window);

