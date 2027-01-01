/*** @lekoala/rich-text v0.5.0 - https://github.com/lekoala/rich-text ***/
(() => {
  var __esm = (fn, res, err) => () => {
    if (fn)
      try {
        res = fn(fn = 0);
      } catch (e) {
        err = [e];
      }
    if (err)
      throw err[0];
    return res;
  };

  // node_modules/@lekoala/floating/src/floating.js
  function crossAxisFor(side) {
    return side === "top" || side === "bottom" ? "x" : "y";
  }
  function parsePlacement(placement) {
    if (!PLACEMENTS.has(placement))
      throw new TypeError(`Unknown placement: ${placement}`);
    const [side, align = null] = placement.split("-");
    return { side, align, crossAxis: crossAxisFor(side) };
  }
  function computeCoords(reference, floating, side, align, rtl, distance) {
    const crossAxis = crossAxisFor(side);
    const commonX = reference.x + reference.width / 2 - floating.width / 2;
    const commonY = reference.y + reference.height / 2 - floating.height / 2;
    const commonAlign = reference[crossAxis === "x" ? "width" : "height"] / 2 - floating[crossAxis === "x" ? "width" : "height"] / 2;
    let coords;
    switch (side) {
      case "top":
        coords = { x: commonX, y: reference.y - floating.height - distance };
        break;
      case "bottom":
        coords = { x: commonX, y: reference.y + reference.height + distance };
        break;
      case "right":
        coords = { x: reference.x + reference.width + distance, y: commonY };
        break;
      case "left":
        coords = { x: reference.x - floating.width - distance, y: commonY };
        break;
      default:
        coords = { x: reference.x, y: reference.y };
    }
    if (align === "start" || align === "end") {
      const direction = (rtl && crossAxis === "x" ? -1 : 1) * (align === "end" ? 1 : -1);
      coords[crossAxis] += commonAlign * direction;
    }
    return coords;
  }
  function overflowOn(position, size, start, end) {
    const overflow = Math.max(start - position, 0) + Math.max(position + size - end, 0);
    return overflow < OVERFLOW_EPSILON ? 0 : overflow;
  }
  function isRTL(reference) {
    const win = reference.ownerDocument?.defaultView;
    if (win && reference instanceof win.Element) {
      return win.getComputedStyle(reference).direction === "rtl";
    }
    return "dir" in reference && reference.dir === "rtl";
  }
  function getViewportBoundary(doc) {
    const win = doc.defaultView;
    if (!win)
      return null;
    const docEl = doc.documentElement;
    const visualViewport = win.visualViewport;
    const x = visualViewport?.offsetLeft || 0;
    const y = visualViewport?.offsetTop || 0;
    let width = visualViewport?.width || docEl.clientWidth || win.innerWidth;
    const height = visualViewport?.height || docEl.clientHeight || win.innerHeight;
    const reserved = doc.compatMode === "BackCompat" ? width - docEl.clientWidth : docEl.clientWidth - docEl.offsetWidth;
    if (reserved > 0 && reserved <= STABLE_SCROLLBAR_MAX_WIDTH) {
      const gutter = win.getComputedStyle?.(docEl).scrollbarGutter;
      if (gutter && gutter !== "auto")
        width -= reserved;
    }
    return { x, y, width, height, right: x + width, bottom: y + height };
  }
  function getBoundary(reference, options) {
    return options.scope ? options.scope.getBoundingClientRect() : getViewportBoundary(reference.ownerDocument);
  }
  function clampToBoundary(position, size, start, end, padding) {
    const paddedMin = start + padding;
    const paddedMax = end - size - padding;
    const fitsPadded = paddedMax >= paddedMin;
    const min = fitsPadded ? paddedMin : start;
    const max = fitsPadded ? paddedMax : end - size;
    return Math.max(min, Math.min(position, max));
  }
  function arrowPercent(referenceCenter, boxStart, size) {
    if (!size)
      return 50;
    const percent = (referenceCenter - boxStart) / size * 100;
    return Math.round(Math.min(100, Math.max(0, percent)) * 1000) / 1000;
  }
  function isOutsideBoundary(rects, boundary) {
    for (let i = 0;i < rects.length; i++) {
      const rect = rects[i];
      if (rect.right >= boundary.x && rect.left <= boundary.right && rect.bottom >= boundary.y && rect.top <= boundary.bottom) {
        return false;
      }
    }
    return true;
  }
  function getAvailableHeight(referenceRect, side, boundary, distance, padding) {
    if (side === "top") {
      return Math.max(0, referenceRect.top - boundary.y - distance - padding);
    }
    if (side === "bottom") {
      return Math.max(0, boundary.bottom - referenceRect.bottom - distance - padding);
    }
    return Math.max(0, boundary.height - padding * 2);
  }
  function isVisible(element) {
    if (element.hidden)
      return false;
    if (typeof element.checkVisibility === "function")
      return element.checkVisibility();
    return element.getClientRects().length > 0;
  }
  function getLayoutSize(element) {
    const width = element.offsetWidth;
    const height = element.offsetHeight;
    if (width && height)
      return { width, height };
    const rect = element.getBoundingClientRect();
    return { width: width || rect.width, height: height || rect.height };
  }
  function sameSize(a, b) {
    return a.width === b.width && a.height === b.height;
  }
  function createTracker(doc) {
    const win = doc.defaultView;
    if (!win)
      throw new TypeError("floating must belong to a document with a browsing context");
    const subscriptions = new Set;
    const pending = new Map;
    const ResizeObserverCtor = win.ResizeObserver;
    let tick = false;
    let listening = false;
    const visualViewport = win.visualViewport;
    function queue(subscription, type) {
      const current = pending.get(subscription);
      if (current === undefined || TYPE_PRIORITY[type] > TYPE_PRIORITY[current]) {
        pending.set(subscription, type);
      }
    }
    function scheduleFlush() {
      if (tick)
        return;
      tick = true;
      win.requestAnimationFrame(() => {
        const notifications = [...pending];
        pending.clear();
        tick = false;
        for (const [subscription, type] of notifications) {
          if (!subscriptions.has(subscription) || !subscription.floating.isConnected)
            continue;
          try {
            subscription.callback({ type });
          } catch (error) {
            reportError(error);
          }
        }
      });
    }
    function reportError(error) {
      if (typeof win.reportError === "function")
        win.reportError(error);
      else
        win.setTimeout(() => {
          throw error;
        });
    }
    function notifyAll(type) {
      for (const subscription of subscriptions)
        queue(subscription, type);
      scheduleFlush();
    }
    function observeSizes(subscription) {
      if (!ResizeObserverCtor)
        return null;
      const { reference, floating } = subscription;
      const measure = (element) => element === reference ? element.getBoundingClientRect() : getLayoutSize(element);
      const initialSizes = new Map;
      const observer = new ResizeObserverCtor((entries) => {
        let changed = false;
        for (const { target } of entries) {
          const initial = initialSizes.get(target);
          initialSizes.delete(target);
          if (!initial || !sameSize(initial, measure(target)))
            changed = true;
        }
        if (!changed)
          return;
        queue(subscription, "element-resize");
        scheduleFlush();
      });
      for (const element of new Set([reference, floating])) {
        if (!element)
          continue;
        initialSizes.set(element, measure(element));
        observer.observe(element, { box: "border-box" });
      }
      return observer;
    }
    const onScroll = () => notifyAll("scroll");
    const onResize = () => notifyAll("resize");
    function startListening() {
      if (listening)
        return;
      doc.addEventListener("scroll", onScroll, { passive: true, capture: true });
      win.addEventListener("resize", onResize, { passive: true });
      visualViewport?.addEventListener("scroll", onScroll, { passive: true });
      visualViewport?.addEventListener("resize", onResize, { passive: true });
      listening = true;
    }
    function stopListening() {
      if (!listening)
        return;
      doc.removeEventListener("scroll", onScroll, { capture: true });
      win.removeEventListener("resize", onResize);
      visualViewport?.removeEventListener("scroll", onScroll);
      visualViewport?.removeEventListener("resize", onResize);
      listening = false;
    }
    return {
      add(reference, floating, callback) {
        const subscription = { reference, floating, callback };
        subscriptions.add(subscription);
        startListening();
        const observer = observeSizes(subscription);
        let stopped = false;
        return () => {
          if (stopped)
            return;
          stopped = true;
          subscriptions.delete(subscription);
          pending.delete(subscription);
          observer?.disconnect();
          if (subscriptions.size === 0)
            stopListening();
        };
      }
    };
  }
  function trackerFor(element) {
    const doc = element.ownerDocument;
    let tracker = trackers.get(doc);
    if (!tracker) {
      tracker = createTracker(doc);
      trackers.set(doc, tracker);
    }
    return tracker;
  }
  function autoUpdate(reference, floating, callback) {
    if (!floating?.ownerDocument) {
      throw new TypeError("autoUpdate() expects a floating HTMLElement");
    }
    if (reference && reference.ownerDocument !== floating.ownerDocument) {
      throw new TypeError("reference and floating must belong to the same document");
    }
    if (typeof callback !== "function")
      throw new TypeError("callback must be a function");
    return trackerFor(floating).add(reference, floating, callback);
  }
  function positionOnce(reference, floating, options) {
    const placement = options.placement === undefined ? "bottom-start" : options.placement;
    let { side, align, crossAxis } = parsePlacement(placement);
    const coordinateSpace = options.coordinateSpace === undefined ? "viewport" : options.coordinateSpace;
    if (!COORDINATE_SPACES.has(coordinateSpace)) {
      throw new TypeError(`Unknown coordinateSpace: ${coordinateSpace}`);
    }
    if (!isVisible(floating))
      return null;
    const distance = options.distance || 0;
    const flip = options.flip !== false;
    const shift = options.shift !== false;
    const shiftPadding = options.shiftPadding ?? 4;
    const rtl = align ? isRTL(reference) : false;
    const rects = reference.getClientRects();
    if (!rects.length)
      return null;
    const rectFor = (s) => s === "bottom" ? rects[rects.length - 1] : rects[0];
    const boundary = getBoundary(reference, options);
    if (!boundary || isOutsideBoundary(rects, boundary))
      return null;
    const floatingRect = getLayoutSize(floating);
    const limits = {
      x: { size: floatingRect.width, start: boundary.x, end: boundary.right },
      y: { size: floatingRect.height, start: boundary.y, end: boundary.bottom }
    };
    const place = (nextSide, nextAlign) => computeCoords(rectFor(nextSide), floatingRect, nextSide, nextAlign, rtl, distance);
    const overflowAt = (position, axis) => {
      const { size, start, end } = limits[axis];
      return overflowOn(position, size, start + shiftPadding, end - shiftPadding);
    };
    const shiftedOverflowAt = (position, axis) => {
      const { size, start, end } = limits[axis];
      return overflowAt(shift ? clampToBoundary(position, size, start, end, shiftPadding) : position, axis);
    };
    let coords = place(side, align);
    const overflowFor = (nextSide, at) => {
      const cross = crossAxisFor(nextSide);
      const main = cross === "x" ? "y" : "x";
      const mainOverflow = overflowAt(at[main], main);
      return { main: mainOverflow, total: mainOverflow + shiftedOverflowAt(at[cross], cross) };
    };
    if (flip) {
      let best = overflowFor(side, coords);
      const consider = (nextSide) => {
        const next = place(nextSide, align);
        const overflow = overflowFor(nextSide, next);
        if (overflow.total < best.total - OVERFLOW_EPSILON) {
          side = nextSide;
          coords = next;
          best = overflow;
        }
      };
      if (best.main > 0)
        consider(OPPOSITE[side]);
      if (crossAxis === "y" && best.main > 0) {
        consider("top");
        consider("bottom");
      }
      crossAxis = crossAxisFor(side);
    }
    if (crossAxis === "x" && shift && align) {
      const overflow = overflowAt(coords.x, "x");
      if (overflow > 0) {
        const nextAlign = align === "end" ? "start" : "end";
        const candidate = place(side, nextAlign);
        if (overflowAt(candidate.x, "x") < overflow - OVERFLOW_EPSILON) {
          align = nextAlign;
          coords = candidate;
        }
      }
    }
    if (shift) {
      const { size, start, end } = limits[crossAxis];
      coords[crossAxis] = clampToBoundary(coords[crossAxis], size, start, end, shiftPadding);
    }
    const resolvedRect = rectFor(side);
    const arrowX = arrowPercent(resolvedRect.x + resolvedRect.width / 2, coords.x, floatingRect.width);
    const arrowY = arrowPercent(resolvedRect.y + resolvedRect.height / 2, coords.y, floatingRect.height);
    const availableHeight = `${getAvailableHeight(resolvedRect, side, boundary, distance, shiftPadding)}px`;
    const { style } = floating;
    const roomChanged = style.getPropertyValue("--available-height") !== availableHeight;
    const win = coordinateSpace === "document" ? reference.ownerDocument.defaultView : null;
    const originX = win ? win.scrollX : 0;
    const originY = win ? win.scrollY : 0;
    style.left = `${coords.x + originX}px`;
    style.top = `${coords.y + originY}px`;
    style.setProperty("--arrow-x", `${arrowX}%`);
    style.setProperty("--arrow-y", `${arrowY}%`);
    style.setProperty("--available-height", availableHeight);
    const resolved = align ? `${side}-${align}` : side;
    floating.dataset.placement = resolved;
    return {
      width: floatingRect.width,
      height: floatingRect.height,
      roomChanged,
      placement: resolved
    };
  }
  function reposition(reference, floating, options = {}) {
    const measured = positionOnce(reference, floating, options);
    if (!measured)
      return false;
    if (measured.roomChanged) {
      if (!sameSize(getLayoutSize(floating), measured)) {
        positionOnce(reference, floating, {
          ...options,
          placement: measured.placement,
          flip: false
        });
      }
    }
    return true;
  }
  function repositionAt(x, y, floating, options = {}) {
    const doc = floating.ownerDocument;
    const win = doc.defaultView;
    const reference = {
      ownerDocument: doc,
      get dir() {
        const docEl = doc.documentElement;
        return win && docEl ? win.getComputedStyle(docEl).direction : "";
      },
      getClientRects: () => win ? [new win.DOMRect(x, y, 0, 0)] : []
    };
    return reposition(reference, floating, options);
  }
  var OPPOSITE, PLACEMENTS, COORDINATE_SPACES, OVERFLOW_EPSILON = 0.001, STABLE_SCROLLBAR_MAX_WIDTH = 25, trackers, TYPE_PRIORITY;
  var init_floating = __esm(() => {
    OPPOSITE = { top: "bottom", bottom: "top", left: "right", right: "left" };
    PLACEMENTS = new Set(Object.keys(OPPOSITE).flatMap((side) => [side, `${side}-start`, `${side}-end`]));
    COORDINATE_SPACES = new Set(["viewport", "document"]);
    trackers = new WeakMap;
    TYPE_PRIORITY = { scroll: 0, resize: 1, "element-resize": 2 };
  });

  // src/panel.js
  class AnchoredPanel {
    constructor({
      document: doc,
      parent,
      className,
      label,
      role = "dialog",
      placement = "bottom-end",
      onClose,
      containsAdditional = undefined
    }) {
      this.document = doc;
      this.onClose = onClose;
      this.containsAdditional = containsAdditional;
      this.placement = placement;
      this.element = doc.createElement("div");
      this.element.className = className;
      this.element.id = `rt-panel-${++uid}`;
      this.element.setAttribute("role", role);
      this.element.setAttribute("aria-label", label);
      this.element.hidden = true;
      if ("showPopover" in this.element)
        this.element.setAttribute("popover", "manual");
      parent.append(this.element);
      this._anchor = null;
      this._previousFocus = null;
      this._stopUpdate = null;
      this._controller = null;
    }
    get isOpen() {
      return !this.element.hidden;
    }
    contains(node) {
      return this.element.contains(node);
    }
    open(anchor, { focus = true } = {}) {
      this.close("reopen");
      this._anchor = anchor;
      const active = this.document.activeElement;
      this._previousFocus = active instanceof HTMLElement ? active : null;
      this.element.hidden = false;
      if (this.element.hasAttribute("popover")) {
        try {
          if (!this.element.matches(":popover-open"))
            this.element.showPopover();
        } catch {}
      }
      this.element.style.removeProperty("--available-height");
      this._position();
      this._startAutoUpdate();
      this._controller = new AbortController;
      const signal = this._controller.signal;
      this.document.addEventListener("pointerdown", this, { capture: true, signal });
      this.element.addEventListener("keydown", this, { signal });
      if (focus)
        this._focusInitial();
    }
    reanchor(anchor) {
      if (!this.isOpen)
        return;
      this._anchor = anchor;
      this._position();
      this._startAutoUpdate();
    }
    close(reason = "programmatic", restoreFocus = reason === "escape") {
      const wasOpen = this.isOpen;
      const previous = this._previousFocus;
      this._stopUpdate?.();
      this._stopUpdate = null;
      this._controller?.abort();
      this._controller = null;
      this._anchor = null;
      this._previousFocus = null;
      if (this.element.hasAttribute("popover")) {
        try {
          if (this.element.matches(":popover-open"))
            this.element.hidePopover();
        } catch {}
      }
      this.element.hidden = true;
      if (restoreFocus && previous?.isConnected)
        previous.focus();
      if (wasOpen && reason !== "reopen")
        this.onClose?.(reason);
    }
    destroy() {
      this.close("destroy", false);
      this.element.remove();
    }
    handleEvent(event) {
      if (event.type === "keydown")
        this._onKeydown(event);
      else
        this._onDocumentPointerdown(event);
    }
    _onDocumentPointerdown(event) {
      const target = event.target;
      if (!(target instanceof Node))
        return;
      if (this.element.contains(target))
        return;
      if (this.containsAdditional?.(target))
        return;
      if (this._anchor?.contains(target))
        return;
      this.close("outside", false);
    }
    _onKeydown(event) {
      if (event.key !== "Escape" || event.defaultPrevented)
        return;
      event.preventDefault();
      event.stopPropagation();
      this.close("escape");
    }
    _startAutoUpdate() {
      if (!this._anchor)
        return;
      this._stopUpdate?.();
      this._stopUpdate = autoUpdate(this._anchor, this.element, () => this._position());
    }
    _position() {
      if (!this._anchor)
        return;
      reposition(this._anchor, this.element, { placement: this.placement, distance: 4 });
    }
    _focusInitial() {
      const target = this.element.querySelector("[data-panel-initial-focus]") ?? this.element.querySelector("input, textarea, select, button, [tabindex]");
      if (target instanceof HTMLElement)
        target.focus();
    }
  }
  var uid = 0;
  var init_panel = __esm(() => {
    init_floating();
  });

  // src/writing-assistant.js
  function mergeLabels(overrides) {
    const labels = { ...DEFAULT_LABELS2 };
    for (const key of Object.keys(DEFAULT_LABELS2)) {
      const value = overrides[key];
      if (typeof value === "string")
        labels[key] = value;
    }
    return labels;
  }
  function languageModel() {
    return globalThis.LanguageModel ?? null;
  }
  async function languageModelAvailability(language) {
    const model = languageModel();
    if (!model)
      return "unavailable";
    try {
      const availability = await model.availability({
        expectedInputs: [{ type: "text", languages: [language] }],
        expectedOutputs: [{ type: "text", languages: [language] }]
      });
      if (["unavailable", "downloadable", "downloading", "available"].includes(availability)) {
        return availability;
      }
    } catch {}
    return "unavailable";
  }
  function mentionsPreserved(beforeHtml, afterHtml, doc) {
    const identity = (html) => {
      const template = doc.createElement("template");
      template.innerHTML = html;
      return [...template.content.querySelectorAll("[data-rt-mention]")].map((mention) => `${mention.getAttribute("data-rt-mention")}\x00${mention.getAttribute("data-id") ?? ""}\x00${mention.textContent?.trim() ?? ""}`);
    };
    const before = identity(beforeHtml);
    const after = identity(afterHtml);
    return before.length === after.length && before.every((value, index) => value === after[index]);
  }
  function hasAssistantContent(html, doc) {
    const template = doc.createElement("template");
    template.innerHTML = html;
    return Boolean(template.content.textContent?.trim());
  }
  function extractAssistantHtml(output) {
    let value = String(output ?? "").trim();
    const fence = value.match(/^```(?:html)?\s*\n([\s\S]*?)\n```$/i);
    if (fence)
      value = fence[1].trim();
    if (!value.startsWith("<") || !value.endsWith(">")) {
      throw new Error("The writing assistant did not return an HTML fragment.");
    }
    const doc = globalThis.document;
    if (doc) {
      const template = doc.createElement("template");
      template.innerHTML = value;
      if (!template.content.firstElementChild)
        throw new Error("The writing assistant did not return an HTML fragment.");
      let hasBlock = false;
      let hasLooseText = false;
      for (const node of template.content.childNodes) {
        if (node.nodeType === Node.COMMENT_NODE) {
          throw new Error("The writing assistant returned text outside the HTML fragment.");
        }
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim())
          hasLooseText = true;
        if (node.nodeType === Node.ELEMENT_NODE && /^(?:p|div|ul|ol|li|blockquote|section|article|h[1-6]|pre|table)$/i.test(node.localName)) {
          hasBlock = true;
        }
      }
      if (hasBlock && hasLooseText) {
        throw new Error("The writing assistant returned text outside the HTML fragment.");
      }
    }
    return value;
  }

  class LanguageModelWritingAssistant {
    constructor(language) {
      this.language = language;
      this._sessionPromises = new Set;
      this._sessions = new Set;
      this._activationPromise = null;
    }
    async activate(onProgress, signal) {
      if (this._activationPromise) {
        await this._activationPromise;
        return;
      }
      const model = languageModel();
      if (!model)
        throw new Error("The language model is unavailable.");
      const promise = model.create({
        expectedInputs: [{ type: "text", languages: [this.language] }],
        expectedOutputs: [{ type: "text", languages: [this.language] }],
        initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
        signal,
        monitor(monitor) {
          monitor.addEventListener("downloadprogress", (event) => {
            const loaded = Number(event.loaded);
            const total = Number(event.total);
            if (!Number.isFinite(loaded))
              return;
            const ratio = Number.isFinite(total) && total > 0 ? loaded / total : loaded;
            const percent = Math.max(0, Math.min(100, Math.round(ratio * 100)));
            onProgress(percent);
          });
        }
      });
      this._activationPromise = promise;
      this._sessionPromises.add(promise);
      try {
        const session = await promise;
        session.destroy?.();
      } finally {
        this._sessionPromises.delete(promise);
        if (this._activationPromise === promise)
          this._activationPromise = null;
      }
    }
    async _session() {
      const model = languageModel();
      if (!model)
        throw new Error("The language model is unavailable.");
      const promise = model.create({
        expectedInputs: [{ type: "text", languages: [this.language] }],
        expectedOutputs: [{ type: "text", languages: [this.language] }],
        initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }]
      });
      this._sessionPromises.add(promise);
      try {
        const session = await promise;
        this._sessions.add(session);
        return session;
      } finally {
        this._sessionPromises.delete(promise);
      }
    }
    async transform(html, action, customInstruction, signal) {
      const instruction = action === "custom" ? String(customInstruction ?? "").trim() : INSTRUCTIONS[action];
      if (!instruction)
        throw new Error("The writing assistant instruction is empty.");
      const session = await this._session();
      try {
        const output = await session.prompt(`Instruction: ${instruction}

HTML fragment:
${html}`, {
          signal
        });
        return extractAssistantHtml(output);
      } finally {
        this._sessions.delete(session);
        session.destroy?.();
      }
    }
    destroy() {
      for (const promise of this._sessionPromises) {
        promise.then((session) => session.destroy?.()).catch(() => {});
      }
      for (const session of this._sessions)
        session.destroy?.();
      this._sessionPromises.clear();
      this._sessions.clear();
    }
  }

  class WritingInstructionPanel {
    constructor(parent, labels) {
      const doc = parent.ownerDocument;
      this.panel = new AnchoredPanel({
        document: doc,
        parent,
        className: "rt-panel rt-instruction-panel",
        label: labels.instructionTitle,
        onClose: (reason) => {
          if (reason !== "submit")
            this._settle(null);
        }
      });
      const title = doc.createElement("div");
      title.className = "rt-panel-title";
      title.textContent = labels.instructionTitle;
      this.form = doc.createElement("div");
      this.form.className = "rt-panel-form";
      this.input = doc.createElement("textarea");
      this.input.className = "rt-panel-input rt-panel-textarea";
      this.input.rows = 4;
      this.input.placeholder = labels.instructionPlaceholder;
      this.input.dataset.panelInitialFocus = "";
      this.input.setAttribute("aria-label", labels.instructionTitle);
      const actions = doc.createElement("div");
      actions.className = "rt-panel-actions";
      const cancel = doc.createElement("button");
      cancel.type = "button";
      cancel.textContent = labels.instructionCancel;
      const generate = doc.createElement("button");
      generate.type = "button";
      generate.className = "rt-panel-primary";
      generate.textContent = labels.instructionGenerate;
      actions.append(cancel, generate);
      this.form.append(this.input, actions);
      this.panel.element.append(title, this.form);
      this._resolve = null;
      const submit = () => {
        const value = this.input.value.trim();
        if (!value)
          return;
        this.panel.close("submit", true);
        this._settle(value);
      };
      generate.addEventListener("click", submit);
      this.input.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.isComposing || !(event.ctrlKey || event.metaKey))
          return;
        event.preventDefault();
        submit();
      });
      cancel.addEventListener("click", () => this.panel.close("cancel", true));
    }
    request(anchor) {
      this.panel.close("reopen", false);
      this._settle(null);
      const answer = new Promise((resolve) => {
        this._resolve = resolve;
      });
      this.panel.open(anchor);
      this.input.select();
      return answer;
    }
    cancel() {
      this.panel.close("cancel", false);
      this._settle(null);
    }
    destroy() {
      this._settle(null);
      this.panel.destroy();
    }
    _settle(value) {
      const resolve = this._resolve;
      this._resolve = null;
      resolve?.(value);
    }
  }

  class WritingActivationPanel {
    constructor(parent, labels, { onEnable, onClose }) {
      const doc = parent.ownerDocument;
      this.labels = labels;
      this.panel = new AnchoredPanel({
        document: doc,
        parent,
        className: "rt-panel rt-activation-panel",
        label: labels.activationTitle,
        onClose
      });
      const title = doc.createElement("div");
      title.className = "rt-panel-title";
      title.textContent = labels.activationTitle;
      const description = doc.createElement("p");
      description.className = "rt-activation-description";
      description.textContent = labels.activationDescription;
      this.progressWrap = doc.createElement("div");
      this.progressWrap.className = "rt-activation-progress";
      this.progressWrap.hidden = true;
      this.progress = doc.createElement("progress");
      this.progress.max = 100;
      this.progress.setAttribute("aria-label", labels.activationTitle);
      this.status = doc.createElement("div");
      this.status.className = "rt-activation-status";
      this.status.setAttribute("aria-live", "polite");
      this.progressWrap.append(this.progress, this.status);
      const actions = doc.createElement("div");
      actions.className = "rt-panel-actions";
      const dismiss = doc.createElement("button");
      dismiss.type = "button";
      dismiss.textContent = labels.instructionCancel;
      this.dismiss = dismiss;
      this.enable = doc.createElement("button");
      this.enable.type = "button";
      this.enable.className = "rt-panel-primary";
      this.enable.textContent = labels.activationEnable;
      this.enable.dataset.panelInitialFocus = "";
      actions.append(dismiss, this.enable);
      this.panel.element.append(title, description, this.progressWrap, actions);
      dismiss.addEventListener("click", () => {
        this.panel.close("dismiss", false);
      });
      this.enable.addEventListener("click", onEnable);
    }
    open(anchor, downloading, percent) {
      this.setState(downloading, percent);
      this.panel.open(anchor);
    }
    setState(downloading, percent) {
      const enableHadFocus = this.panel.element.ownerDocument.activeElement === this.enable;
      this.enable.hidden = downloading;
      this.dismiss.textContent = downloading ? this.labels.activationClose : this.labels.instructionCancel;
      if (downloading) {
        this.enable.removeAttribute("data-panel-initial-focus");
        this.dismiss.dataset.panelInitialFocus = "";
      } else {
        this.dismiss.removeAttribute("data-panel-initial-focus");
        this.enable.dataset.panelInitialFocus = "";
      }
      if (enableHadFocus)
        this.dismiss.focus();
      this.progressWrap.hidden = !downloading;
      if (!downloading)
        return;
      if (percent == null) {
        this.progress.removeAttribute("value");
        this.status.textContent = "";
        return;
      }
      this.progress.value = percent;
      this.status.textContent = this.labels.activationProgress.replaceAll("{percent}", String(percent));
    }
    close() {
      this.panel.close("programmatic", false);
    }
    destroy() {
      this.panel.destroy();
    }
  }

  class WritingAssistant {
    #host;
    #labels;
    #availability = "pending";
    #model = null;
    #abort = null;
    #request = 0;
    #busy = false;
    #pending = null;
    #menuPanel = null;
    #menu = null;
    #menuAnchor = null;
    #previewPanel = null;
    #preview = null;
    #instructionPanel = null;
    #activationPanel = null;
    #activationAnchor = null;
    #activationAbort = null;
    #activating = false;
    #activationProgress = null;
    #controller = new AbortController;
    #disposed = false;
    constructor(host, labels = {}) {
      this.#host = host;
      this.#labels = mergeLabels(labels);
      const signal = this.#controller.signal;
      host.shell.addEventListener("focusout", () => {
        queueMicrotask(() => {
          if (this.#disposed)
            return;
          const active = this.#doc().activeElement;
          if (active && this.#host.shell.contains(active))
            return;
          this.#closeMenu();
        });
      }, { signal });
      host.shell.addEventListener("click", (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const button = target?.closest("button[data-command]");
        if (button instanceof HTMLButtonElement && this.#host.toolbar.contains(button) && button.dataset.command !== "ai") {
          this.#closeMenu();
        }
      }, { capture: true, signal });
      this.#setup();
    }
    get visible() {
      return ["downloadable", "downloading", "available"].includes(this.#availability);
    }
    get popupType() {
      return this.#availability === "available" ? "menu" : "dialog";
    }
    get busy() {
      return this.#busy;
    }
    toggle() {
      if (this.#availability !== "available") {
        if (this.#activationPanel?.panel.isOpen)
          this.#closeActivation();
        else
          this.#openActivation();
        return;
      }
      if (this.#menuPanel?.isOpen)
        this.#closeMenu();
      else
        this.#openMenu();
    }
    invalidate() {
      this.#cancelRequest();
      this.#closePreview();
    }
    reset() {
      this.#cancelRequest();
      this.closeOverlays();
    }
    closeOverlays() {
      this.#closeInstruction();
      this.#closeActivation();
      this.#closeMenu();
      this.#closePreview();
    }
    reanchor(anchor) {
      if (this.#activationPanel?.panel.isOpen) {
        if (anchor) {
          if (this.#activationAnchor !== anchor)
            this.#activationAnchor?.setAttribute("aria-expanded", "false");
          this.#activationAnchor = anchor;
          anchor.setAttribute("aria-controls", this.#activationPanel.panel.element.id);
          anchor.setAttribute("aria-expanded", "true");
          this.#activationPanel.panel.reanchor(anchor);
        } else {
          this.#activationPanel.panel.close("rebuild", false);
        }
      }
      if (this.#instructionPanel?.panel.isOpen) {
        if (anchor)
          this.#instructionPanel.panel.reanchor(anchor);
        else
          this.#instructionPanel.panel.close("rebuild", false);
      }
      if (this.#previewPanel?.isOpen) {
        if (anchor)
          this.#previewPanel.reanchor(anchor);
        else
          this.#previewPanel.close("rebuild", false);
      }
      if (!this.#menuPanel?.isOpen || !this.#menu)
        return;
      if (!anchor) {
        this.#closeMenu();
        return;
      }
      if (this.#menuAnchor !== anchor)
        this.#menuAnchor?.setAttribute("aria-expanded", "false");
      this.#menuAnchor = anchor;
      anchor.setAttribute("aria-controls", this.#menu.id);
      anchor.setAttribute("aria-expanded", "true");
      this.#menuPanel.reanchor(anchor);
    }
    dispose() {
      if (this.#disposed)
        return;
      this.#disposed = true;
      this.#cancelRequest();
      this.#activationAbort?.abort();
      this.closeOverlays();
      this.#instructionPanel?.destroy();
      this.#activationPanel?.destroy();
      this.#previewPanel?.destroy();
      this.#menuPanel?.destroy();
      this.#controller.abort();
      this.#model?.destroy();
    }
    #doc() {
      return this.#host.shell.ownerDocument;
    }
    #anchor() {
      const button = this.#host.toolbar.querySelector('[data-command="ai"]');
      return button instanceof HTMLButtonElement ? button : null;
    }
    async #setup() {
      try {
        const language = this.#language();
        const availability = await languageModelAvailability(language);
        if (this.#disposed)
          return;
        this.#availability = availability;
        if (availability === "unavailable")
          return;
        this.#model = new LanguageModelWritingAssistant(language);
        if (this.visible)
          this.#host.rebuildToolbar();
      } catch {
        if (!this.#disposed)
          this.#availability = "unavailable";
      }
    }
    #language() {
      const source = this.#host.source;
      const doc = source.ownerDocument;
      const value = source.closest("[lang]")?.getAttribute("lang") || doc.documentElement.lang || "en";
      return value.split("-")[0].toLowerCase() || "en";
    }
    #ensureUi() {
      if (this.#menu && this.#previewPanel && this.#activationPanel)
        return;
      const doc = this.#doc();
      const menuPanel = new AnchoredPanel({
        document: doc,
        parent: this.#host.shell,
        className: "rt-assistant-menu",
        label: this.#labels.menuLabel,
        role: "menu",
        onClose: (reason) => {
          const anchor = this.#menuAnchor;
          anchor?.setAttribute("aria-expanded", "false");
          this.#menuAnchor = null;
          if (reason === "escape")
            anchor?.focus();
        }
      });
      const menu = menuPanel.element;
      menu.id = `rt-assistant-menu-${++uid2}`;
      for (const [action, label] of [
        ["proofread", this.#labels.proofread],
        ["rewrite", this.#labels.rewrite],
        ["shorten", this.#labels.shorten],
        ["expand", this.#labels.expand],
        ["custom", this.#labels.customInstruction]
      ]) {
        const item = doc.createElement("button");
        item.type = "button";
        item.className = "rt-assistant-action";
        item.dataset.assistantAction = action;
        item.setAttribute("role", "menuitem");
        item.textContent = label;
        menu.append(item);
      }
      menu.addEventListener("mousedown", (event) => {
        if (event.target instanceof Element && event.target.closest("button"))
          event.preventDefault();
      }, { signal: this.#controller.signal });
      menu.addEventListener("keydown", (event) => this.#onMenuKeydown(event), {
        signal: this.#controller.signal
      });
      menu.addEventListener("click", (event) => this.#onMenuClick(event), { signal: this.#controller.signal });
      const previewPanel = new AnchoredPanel({
        document: doc,
        parent: this.#host.shell,
        className: "rt-panel rt-assistant-preview",
        label: this.#labels.previewLabel,
        onClose: () => {
          this.#pending = null;
        }
      });
      const preview = previewPanel.element;
      const meta = doc.createElement("div");
      meta.className = "rt-assistant-meta";
      meta.dataset.assistantMeta = "";
      const content = doc.createElement("div");
      content.className = "rt-assistant-content";
      content.dataset.assistantContent = "";
      const actions = doc.createElement("div");
      actions.className = "rt-assistant-actions rt-panel-actions";
      const apply = doc.createElement("button");
      apply.type = "button";
      apply.className = "rt-panel-primary";
      apply.dataset.assistantApply = "";
      apply.textContent = this.#labels.previewApply;
      const dismiss = doc.createElement("button");
      dismiss.type = "button";
      dismiss.dataset.assistantDismiss = "";
      dismiss.textContent = this.#labels.previewDismiss;
      actions.append(apply, dismiss);
      preview.append(meta, content, actions);
      preview.addEventListener("click", (event) => this.#onPreviewClick(event), {
        signal: this.#controller.signal
      });
      this.#instructionPanel = new WritingInstructionPanel(this.#host.shell, this.#labels);
      this.#activationPanel = new WritingActivationPanel(this.#host.shell, this.#labels, {
        onEnable: () => this.#startActivation(),
        onClose: () => {
          this.#activationAnchor?.setAttribute("aria-expanded", "false");
          this.#activationAnchor = null;
        }
      });
      this.#menuPanel = menuPanel;
      this.#menu = menu;
      this.#preview = preview;
      this.#previewPanel = previewPanel;
    }
    #openMenu() {
      if (this.#availability !== "available" || !this.visible || this.#busy || !this.#host.editable())
        return;
      this.#host.closeTransientUI();
      this.#closeInstruction();
      this.#closeActivation();
      this.#closePreview();
      this.#ensureUi();
      const menu = this.#menu;
      const anchor = this.#anchor();
      if (!menu || !anchor)
        return;
      this.#menuAnchor = anchor;
      anchor.setAttribute("aria-controls", menu.id);
      anchor.setAttribute("aria-expanded", "true");
      this.#menuPanel?.open(anchor);
    }
    #closeMenu() {
      this.#menuPanel?.close("programmatic", false);
    }
    #openActivation() {
      if (this.#availability === "available" || !this.visible || this.#busy || !this.#host.editable()) {
        return;
      }
      this.#host.closeTransientUI();
      this.#closeInstruction();
      this.#closeMenu();
      this.#closePreview();
      this.#ensureUi();
      const anchor = this.#anchor();
      if (!this.#activationPanel || !anchor)
        return;
      const start = this.#availability === "downloading" && !this.#activating;
      this.#activationAnchor = anchor;
      anchor.setAttribute("aria-controls", this.#activationPanel.panel.element.id);
      anchor.setAttribute("aria-expanded", "true");
      this.#activationPanel.open(anchor, this.#activating || start, this.#activationProgress);
      if (start)
        this.#startActivation();
    }
    #closeActivation() {
      this.#activationPanel?.close();
    }
    #syncActivationPanel() {
      this.#activationPanel?.setState(this.#activating, this.#activationProgress);
    }
    #startActivation() {
      if (!this.#model || this.#activating || this.#disposed)
        return;
      const model = this.#model;
      const controller = new AbortController;
      this.#activationAbort = controller;
      this.#activating = true;
      this.#activationProgress = null;
      this.#syncActivationPanel();
      model.activate((percent) => {
        if (this.#disposed || controller.signal.aborted)
          return;
        this.#activationProgress = percent;
        this.#syncActivationPanel();
      }, controller.signal).then(() => {
        if (this.#disposed)
          return;
        const panel = this.#activationPanel?.panel;
        const active = this.#doc().activeElement;
        const reopen = Boolean(panel?.isOpen);
        const focusInPanel = Boolean(reopen && active && panel?.contains(active));
        const aborted = controller.signal.aborted;
        this.#activating = false;
        this.#activationAbort = null;
        this.#activationProgress = null;
        this.#availability = "available";
        if (reopen)
          this.#closeActivation();
        this.#host.rebuildToolbar();
        if (!aborted && focusInPanel && this.visible && this.#host.editable())
          this.#openMenu();
      }, (error) => {
        if (this.#disposed)
          return;
        this.#activating = false;
        this.#activationAbort = null;
        this.#activationProgress = null;
        if (this.#availability !== "unavailable")
          this.#availability = "downloadable";
        this.#syncActivationPanel();
        if (!controller.signal.aborted)
          this.#host.reportError("activate", error);
      });
    }
    #onMenuKeydown(event) {
      const menu = this.#menu;
      if (!menu)
        return;
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key))
        return;
      const items = [...menu.querySelectorAll("button")].filter((item) => item instanceof HTMLButtonElement);
      if (!items.length)
        return;
      let index = items.indexOf(event.target);
      if (event.key === "Home")
        index = 0;
      else if (event.key === "End")
        index = items.length - 1;
      else
        index = (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
      event.preventDefault();
      items[index]?.focus();
    }
    #onMenuClick(event) {
      const target = event.target instanceof Element ? event.target : null;
      const action = target?.closest("[data-assistant-action]");
      if (!(action instanceof HTMLElement) || !this.#menu?.contains(action))
        return;
      this.#closeMenu();
      this.#host.focusEditor();
      this.#run(action.dataset.assistantAction ?? "");
    }
    #onPreviewClick(event) {
      const target = event.target instanceof Element ? event.target : null;
      if (!target)
        return;
      if (target.closest("[data-assistant-apply]"))
        this.#applyPreview();
      else if (target.closest("[data-assistant-dismiss]"))
        this.#dismissPreview();
    }
    #cancelRequest() {
      this.#request += 1;
      this.#abort?.abort();
      this.#abort = null;
      if (!this.#busy)
        return;
      this.#busy = false;
      if (!this.#disposed)
        this.#host.updateToolbar();
    }
    #closeInstruction() {
      this.#instructionPanel?.cancel();
    }
    #requestInstruction() {
      this.#ensureUi();
      const anchor = this.#anchor();
      if (!this.#instructionPanel || !anchor)
        return Promise.resolve(null);
      this.#host.closeTransientUI();
      this.#closePreview();
      return this.#instructionPanel.request(anchor);
    }
    async #run(action) {
      if (!this.#model || this.#availability !== "available" || !this.visible || !this.#host.editable() || this.#busy) {
        return;
      }
      let customInstruction;
      if (action === "custom") {
        customInstruction = await this.#requestInstruction();
        if (!customInstruction?.trim() || this.#disposed || !this.#host.editable())
          return;
      }
      this.#host.closeTransientUI();
      const html = this.#host.getHTML();
      if (!html.trim())
        return;
      const request = ++this.#request;
      this.#abort?.abort();
      const controller = new AbortController;
      this.#abort = controller;
      this.#busy = true;
      this.#closePreview();
      this.#host.updateToolbar();
      try {
        const corrected = await this.#model.transform(html, action, customInstruction, controller.signal);
        if (this.#disposed || controller.signal.aborted || request !== this.#request)
          return;
        if (this.#host.getHTML() !== html)
          return;
        const sanitized = this.#host.sanitizeHTML(corrected);
        const doc = this.#doc();
        if (!hasAssistantContent(sanitized, doc)) {
          throw new Error("The writing assistant returned an empty correction.");
        }
        if (!mentionsPreserved(html, sanitized, doc)) {
          throw new Error("The writing assistant changed a structured mention.");
        }
        this.#pending = { action, html: sanitized, sourceHtml: html };
        this.#showPreview();
      } catch (error) {
        if (!controller.signal.aborted && !this.#disposed)
          this.#host.reportError(action, error);
      } finally {
        if (request === this.#request) {
          this.#abort = null;
          this.#busy = false;
          if (!this.#disposed)
            this.#host.updateToolbar();
        }
      }
    }
    #showPreview() {
      const pending = this.#pending;
      if (!pending)
        return;
      this.#ensureUi();
      const preview = this.#preview;
      const anchor = this.#anchor();
      if (!preview || !anchor)
        return;
      const meta = preview.querySelector("[data-assistant-meta]");
      const content = preview.querySelector("[data-assistant-content]");
      if (meta) {
        const actionLabels = {
          proofread: this.#labels.proofread,
          rewrite: this.#labels.rewrite,
          shorten: this.#labels.shorten,
          expand: this.#labels.expand,
          custom: this.#labels.instructionTitle
        };
        const actionLabel = actionLabels[pending.action] ?? pending.action;
        meta.textContent = this.#labels.previewMeta.replaceAll("{action}", () => actionLabel);
      }
      if (content) {
        const template = this.#doc().createElement("template");
        template.innerHTML = pending.html;
        content.replaceChildren(template.content);
      }
      const active = this.#doc().activeElement;
      const focusPreview = Boolean(active && (active === this.#host.surface || this.#host.toolbar.contains(active)));
      this.#previewPanel?.open(anchor, { focus: focusPreview });
    }
    #closePreview() {
      this.#pending = null;
      this.#previewPanel?.close("programmatic", false);
    }
    #applyPreview() {
      const pending = this.#pending;
      if (!pending || !this.#host.editable())
        return;
      if (this.#host.getHTML() !== pending.sourceHtml) {
        this.#closePreview();
        return;
      }
      this.#closePreview();
      this.#host.replaceHTML(pending.html);
    }
    #dismissPreview() {
      this.#closePreview();
      this.#host.focusEditor();
    }
  }
  var uid2 = 0, SYSTEM_PROMPT = `You transform HTML fragments from a small rich text editor.
Return only the transformed HTML fragment: no explanation, markdown, code fence or wrapper document.
Preserve the existing tags, block structure, links and attributes as much as the instruction allows.
Never remove or alter spans with data-rt-mention or their data-id attributes.
For proofreading, edit text nodes only.`, INSTRUCTIONS, DEFAULT_LABELS2;
  var init_writing_assistant = __esm(() => {
    init_panel();
    INSTRUCTIONS = {
      proofread: "Correct spelling, grammar and punctuation without rewriting the text unnecessarily.",
      rewrite: "Rewrite the text clearly while preserving its meaning and approximate length.",
      shorten: "Shorten the text while preserving its essential meaning.",
      expand: "Expand the text with relevant detail while preserving its meaning and tone."
    };
    DEFAULT_LABELS2 = Object.freeze({
      menuLabel: "Writing assistant actions",
      proofread: "Proofread",
      rewrite: "Rewrite",
      shorten: "Shorten",
      expand: "Expand",
      customInstruction: "Custom instruction…",
      instructionTitle: "Custom instruction",
      instructionPlaceholder: "Make this message more concise.",
      instructionCancel: "Cancel",
      instructionGenerate: "Generate",
      previewLabel: "Writing assistant suggestion",
      previewApply: "Apply correction",
      previewDismiss: "Dismiss",
      previewMeta: "{action}",
      activationTitle: "Writing assistant",
      activationDescription: "Your browser supports local AI. A one-time model download is required to enable writing assistance.",
      activationEnable: "Enable AI",
      activationClose: "Close",
      activationProgress: "Downloading the language model… {percent}%"
    });
  });

  // src/rich-text.js
  init_floating();

  // node_modules/squire-rte/dist/squire.mjs
  var gt = () => true;
  var _ = class {
    constructor(t, e, n) {
      this.root = t, this.currentNode = t, this.nodeType = e, this.filter = n || gt;
    }
    isAcceptableNode(t) {
      let e = t.nodeType;
      return !!((e === Node.ELEMENT_NODE ? 1 : e === Node.TEXT_NODE ? 4 : 0) & this.nodeType) && this.filter(t);
    }
    nextNode() {
      let t = this.root, e = this.currentNode, n;
      for (;; ) {
        for (n = e.firstChild;!n && e && e !== t; )
          n = e.nextSibling, n || (e = e.parentNode);
        if (!n)
          return null;
        if (this.isAcceptableNode(n))
          return this.currentNode = n, n;
        e = n;
      }
    }
    previousNode() {
      let t = this.root, e = this.currentNode, n;
      for (;; ) {
        if (e === t)
          return null;
        if (n = e.previousSibling, n)
          for (;e = n.lastChild; )
            n = e;
        else
          n = e.parentNode;
        if (!n)
          return null;
        if (this.isAcceptableNode(n))
          return this.currentNode = n, n;
        e = n;
      }
    }
    previousPONode() {
      let t = this.root, e = this.currentNode, n;
      for (;; ) {
        for (n = e.lastChild;!n && e && e !== t; )
          n = e.previousSibling, n || (e = e.parentNode);
        if (!n)
          return null;
        if (this.isAcceptableNode(n))
          return this.currentNode = n, n;
        e = n;
      }
    }
  };
  var ee = navigator.userAgent;
  var fe = /Mac OS X/.test(ee);
  var ue = /Windows NT/.test(ee);
  var be = /iP(?:ad|hone|od)/.test(ee) || fe && !!navigator.maxTouchPoints;
  var Pt = /Android/.test(ee);
  var We = /Gecko\//.test(ee);
  var re = /Edge\//.test(ee);
  var Nt = !re && /WebKit\//.test(ee);
  var y = fe || be ? "Meta-" : "Ctrl-";
  var ie = Nt;
  var ze = "onbeforeinput" in document && "inputType" in new InputEvent("input");
  var A = /[^ \t\r\n\u200B]/;
  var Tt = /^(?:#text|A(?:BBR|CRONYM)?|B(?:R|D[IO])?|C(?:ITE|ODE)|D(?:ATA|EL|FN)|EM|FONT|HR|I(?:FRAME|MG|NPUT|NS)?|KBD|Q|R(?:P|T|UBY)|S(?:AMP|MALL|PAN|TR(?:IKE|ONG)|U[BP])?|TIME|U|VAR|WBR)$/;
  var _t = new Set(["BR", "HR", "IFRAME", "IMG", "INPUT"]);
  var Ct = 0;
  var Re = 1;
  var Ke = 2;
  var $e = 3;
  var he = new WeakMap;
  var me = () => {
    he = new WeakMap;
  };
  var W = (o) => _t.has(o.nodeName);
  var ye = (o) => {
    switch (o.nodeType) {
      case 8:
      case 3:
        return Re;
      case 1:
      case 11:
        if (he.has(o))
          return he.get(o);
        break;
      default:
        return Ct;
    }
    let t;
    return Array.from(o.childNodes).every(N) ? Tt.test(o.nodeName) ? t = Re : t = Ke : t = $e, he.set(o, t), t;
  };
  var N = (o) => ye(o) === Re;
  var F = (o) => ye(o) === Ke;
  var K = (o) => ye(o) === $e;
  var h = (o, t, e) => {
    let n = document.createElement(o);
    if (t instanceof Array && (e = t, t = null), t)
      for (let i in t) {
        let s = t[i];
        s !== undefined && n.setAttribute(i, s);
      }
    return e && e.forEach((i) => n.appendChild(i)), n;
  };
  var Oe = (o, t) => W(o) || o.nodeType !== t.nodeType || o.nodeName !== t.nodeName ? false : o instanceof HTMLElement && t instanceof HTMLElement ? o.nodeName !== "A" && o.className === t.className && o.style.cssText === t.style.cssText : true;
  var pe = (o, t, e) => {
    if (o.nodeName !== t)
      return false;
    for (let n in e)
      if (!("getAttribute" in o) || o.getAttribute(n) !== e[n])
        return false;
    return true;
  };
  var g = (o, t, e, n) => {
    for (;o && o !== t; ) {
      if (pe(o, e, n))
        return o;
      o = o.parentNode;
    }
    return null;
  };
  var ge = (o, t) => {
    let e = o.childNodes;
    for (;t && o instanceof Element; )
      o = e[t - 1], e = o.childNodes, t = e.length;
    return o;
  };
  var Be = (o, t) => {
    let e = o;
    if (e instanceof Element) {
      let n = e.childNodes;
      if (t < n.length)
        e = n[t];
      else {
        for (;e && !e.nextSibling; )
          e = e.parentNode;
        e && (e = e.nextSibling);
      }
    }
    return e;
  };
  var L = (o) => o instanceof Element || o instanceof DocumentFragment ? o.childNodes.length : o instanceof CharacterData ? o.length : 0;
  var T = (o) => {
    let t = document.createDocumentFragment(), e = o.firstChild;
    for (;e; )
      t.appendChild(e), e = o.firstChild;
    return t;
  };
  var E = (o) => {
    let t = o.parentNode;
    return t && t.removeChild(o), o;
  };
  var k = (o, t) => {
    let e = o.parentNode;
    e && e.replaceChild(t, o);
  };
  var vt = (o) => o instanceof Element ? o.nodeName === "BR" : A.test(o.data);
  var te = (o, t) => {
    let e = o.parentNode;
    for (;N(e); )
      e = e.parentNode;
    let n = new _(e, 5, vt);
    return n.currentNode = o, !!n.nextNode() || t && !n.previousNode();
  };
  var le = (o, t) => {
    let e = new _(o, 4), n, i;
    for (;n = e.nextNode(); )
      for (;(i = n.data.indexOf("​")) > -1 && (!t || n.parentNode !== t); )
        if (n.length === 1) {
          let s = n, r = s.parentNode;
          for (;r && (r.removeChild(s), e.currentNode = r, !(!N(r) || L(r))); )
            s = r, r = s.parentNode;
          break;
        } else
          n.deleteData(i, 1);
  };
  var xt = 0;
  var bt = 1;
  var Rt = 2;
  var Lt = 3;
  var z = (o, t, e) => {
    let n = document.createRange();
    if (n.selectNode(t), e) {
      let i = o.compareBoundaryPoints(Lt, n) > -1, s = o.compareBoundaryPoints(bt, n) < 1;
      return !i && !s;
    } else {
      let i = o.compareBoundaryPoints(xt, n) < 1, s = o.compareBoundaryPoints(Rt, n) > -1;
      return i && s;
    }
  };
  var De = (o) => o instanceof Text || o.nodeType === 1 && !W(o);
  var C = (o) => {
    let { startContainer: t, startOffset: e, endContainer: n, endOffset: i } = o;
    for (;!(t instanceof Text); ) {
      let s = t.childNodes[e];
      if (!s || !De(s)) {
        if (e && (s = t.childNodes[e - 1], s instanceof Text)) {
          let r = s, l;
          for (;!r.length && (l = r.previousSibling) && l instanceof Text; )
            r.remove(), r = l;
          t = r, e = r.data.length;
        }
        break;
      }
      t = s, e = 0;
    }
    if (i)
      for (;!(n instanceof Text); ) {
        let s = n.childNodes[i - 1];
        if (!s || !De(s)) {
          if (s && s.nodeName === "BR" && !te(s, false)) {
            i -= 1;
            continue;
          }
          break;
        }
        n = s, i = L(n);
      }
    else
      for (;!(n instanceof Text); ) {
        let s = n.firstChild;
        if (!s || !De(s))
          break;
        n = s;
      }
    o.setStart(t, e), o.setEnd(n, i);
  };
  var $ = (o, t, e, n) => {
    let { startContainer: i, startOffset: s, endContainer: r, endOffset: l } = o, a;
    for (t || (t = o.commonAncestorContainer), e || (e = t);!s && i !== t && i !== n; )
      a = i.parentNode, s = Array.from(a.childNodes).indexOf(i), i = a;
    for (;!(r === e || r === n || (r.nodeType !== 3 && r.childNodes[l] && r.childNodes[l].nodeName === "BR" && !te(r.childNodes[l], false) && (l += 1), l !== L(r))); )
      a = r.parentNode, l = Array.from(a.childNodes).indexOf(r) + 1, r = a;
    o.setStart(i, s), o.setEnd(r, l);
  };
  var Ae = (o, t, e) => {
    let n = g(o.endContainer, e, t);
    if (n && (n = n.parentNode)) {
      let i = o.cloneRange();
      $(i, n, n, e), i.endContainer === n && (o.setStart(i.endContainer, i.endOffset), o.setEnd(i.endContainer, i.endOffset));
    }
    return o;
  };
  var x = (o) => {
    let t = null;
    if (o instanceof Text)
      return o;
    if (N(o)) {
      let e = o.firstChild;
      if (ie)
        for (;e && e instanceof Text && !e.data; )
          o.removeChild(e), e = o.firstChild;
      e || (ie ? t = document.createTextNode("​") : t = document.createTextNode(""));
    } else if ((o instanceof Element || o instanceof DocumentFragment) && !o.querySelector("BR") && !A.test(o.textContent || "")) {
      t = h("BR");
      let e = o, n;
      for (;(n = e.lastElementChild) && !N(n); )
        e = n;
      o = e, o instanceof HTMLElement && o.contentEditable === "true" && (o = h("DIV"), e.appendChild(o));
    }
    if (t)
      try {
        o.appendChild(t);
      } catch {}
    return o;
  };
  var B = (o, t) => {
    let e = null;
    return /^(?:TABLE|TBODY|TR|TH|TD|P)/.test(o.nodeName) || (Array.from(o.childNodes).forEach((n) => {
      let i = n.nodeName === "BR";
      !i && N(n) ? (e || (e = h("DIV")), e.appendChild(n)) : (i || e) && (e || (e = h("DIV")), x(e), i ? o.replaceChild(e, n) : o.insertBefore(e, n), e = null), K(n) && B(n, t);
    }), e && o.appendChild(x(e))), o;
  };
  var I = (o, t, e, n) => {
    if (!e.contains(o))
      throw new Error("split: stopNode does not contain node");
    if (o instanceof Text && o !== e) {
      if (typeof t != "number")
        throw new Error("Offset must be a number to split text node!");
      if (!o.parentNode)
        throw new Error("Cannot split text node with no parent!");
      return I(o.parentNode, o.splitText(t), e, n);
    }
    let i = typeof t == "number" ? t < o.childNodes.length ? o.childNodes[t] : null : t, s = o.parentNode;
    if (!s || o === e || !(o instanceof Element))
      return i;
    let r = o.cloneNode(false);
    for (;i; ) {
      let l = i.nextSibling;
      r.appendChild(i), i = l;
    }
    return o instanceof HTMLOListElement && g(o, n, "BLOCKQUOTE") && (r.start = (+o.start || 1) + o.childNodes.length - 1), x(o), x(r), s.insertBefore(r, o.nextSibling), I(s, r, e, n);
  };
  var Ze = (o, t) => {
    let e = o.childNodes, n = e.length, i = [];
    for (;n--; ) {
      let s = e[n], r = n ? e[n - 1] : null;
      if (r && N(s) && Oe(s, r))
        t.startContainer === s && (t.startContainer = r, t.startOffset += L(r)), t.endContainer === s && (t.endContainer = r, t.endOffset += L(r)), t.startContainer === o && (t.startOffset > n ? t.startOffset -= 1 : t.startOffset === n && (t.startContainer = r, t.startOffset = L(r))), t.endContainer === o && (t.endOffset > n ? t.endOffset -= 1 : t.endOffset === n && (t.endContainer = r, t.endOffset = L(r))), E(s), s instanceof Text ? r.appendData(s.data) : i.push(T(s));
      else if (s instanceof Element) {
        let l;
        for (;l = i.pop(); )
          s.appendChild(l);
        Ze(s, t);
      }
    }
  };
  var ne = (o, t) => {
    let e = o instanceof Text ? o.parentNode : o;
    if (e instanceof Element) {
      let n = { startContainer: t.startContainer, startOffset: t.startOffset, endContainer: t.endContainer, endOffset: t.endOffset };
      Ze(e, n), t.setStart(n.startContainer, n.startOffset), t.setEnd(n.endContainer, n.endOffset);
    }
  };
  var V = (o, t, e, n) => {
    let i = t, s, r;
    for (;(s = i.parentNode) && s !== n && s instanceof Element && s.childNodes.length === 1; )
      i = s;
    E(i), r = o.childNodes.length;
    let l = o.lastChild;
    l && l.nodeName === "BR" && (o.removeChild(l), r -= 1), o.appendChild(T(t)), e.setStart(o, r), e.collapse(true), ne(o, e);
  };
  var H = (o, t) => {
    let { previousSibling: e, firstChild: n } = o, i = o.nodeName === "LI";
    if (!(i && (!n || !/^[OU]L$/.test(n.nodeName)))) {
      if (e && Oe(e, o)) {
        if (!K(e))
          if (i) {
            let r = h("DIV");
            r.appendChild(T(e)), e.appendChild(r);
          } else
            return;
        E(o);
        let s = !K(o);
        e.appendChild(T(o)), s && B(e, t), n && H(n, t);
      } else if (i) {
        let s = h("DIV");
        o.insertBefore(s, n), x(s);
      }
    }
  };
  var Ge = { "font-weight": { regexp: /^bold|^700/i, replace() {
    return h("B");
  } }, "font-style": { regexp: /^italic/i, replace() {
    return h("I");
  } }, "font-family": { regexp: A, replace(o, t) {
    let e = h("SPAN", { class: o.fontFamily });
    return e.style.fontFamily = t, e;
  } }, "font-size": { regexp: A, replace(o, t) {
    let e = h("SPAN", { class: o.fontSize });
    return e.style.fontSize = t, e;
  } }, "text-decoration": { regexp: /^underline/i, replace() {
    return h("U");
  } } };
  var kt = (o, t, e) => {
    let n = o.style, i, s;
    for (let r in Ge) {
      let l = Ge[r], a = n.getPropertyValue(r);
      if (a && l.regexp.test(a)) {
        let d = l.replace(e.classNames, a);
        if (d.nodeName === o.nodeName && d.className === o.className)
          continue;
        s || (s = d), i && i.appendChild(d), i = d, o.style.removeProperty(r);
      }
    }
    return s && i && (i.appendChild(T(o)), o.style.cssText ? o.appendChild(s) : k(o, s)), i || o;
  };
  var Ne = (o) => (t, e) => {
    let n = h(o), i = t.attributes;
    for (let s = 0, r = i.length;s < r; s += 1) {
      let l = i[s];
      n.setAttribute(l.name, l.value);
    }
    return e.replaceChild(n, t), n.appendChild(T(t)), n;
  };
  var yt = { 1: "10", 2: "13", 3: "16", 4: "18", 5: "24", 6: "32", 7: "48" };
  var je = { STRONG: Ne("B"), EM: Ne("I"), INS: Ne("U"), STRIKE: Ne("S"), SPAN: kt, FONT: (o, t, e) => {
    let n = o, { face: i, size: s, color: r } = n, l = e.classNames, a, d, c, u, f;
    return i && (a = h("SPAN", { class: l.fontFamily }), a.style.fontFamily = i, f = a, u = a), s && (d = h("SPAN", { class: l.fontSize }), d.style.fontSize = yt[s] + "px", f || (f = d), u && u.appendChild(d), u = d), r && /^#?([\dA-F]{3}){1,2}$/i.test(r) && (r.charAt(0) !== "#" && (r = "#" + r), c = h("SPAN", { class: l.color }), c.style.color = r, f || (f = c), u && u.appendChild(c), u = c), (!f || !u) && (f = u = h("SPAN")), t.replaceChild(f, n), u.appendChild(T(n)), u;
  }, TT: (o, t, e) => {
    let n = h("SPAN", { class: e.classNames.fontFamily, style: 'font-family:menlo,consolas,"courier new",monospace' });
    return t.replaceChild(n, o), n.appendChild(T(o)), n;
  } };
  var Qe = /^(?:A(?:DDRESS|RTICLE|SIDE|UDIO)?|BLOCKQUOTE|CAPTION|D(?:[DLT]|IV)|F(?:IGURE|IGCAPTION|OOTER)|H[1-6]|HEADER|L(?:ABEL|EGEND|I)|O(?:L|UTPUT)|P(?:RE)?|SECTION|T(?:ABLE|BODY|D|FOOT|H|HEAD|R)|COL(?:GROUP)?|UL)$/;
  var Ot = /^(?:HEAD|META|STYLE)$/;
  var Xe = (o, t, e, n) => {
    let i = [], s = false, r = true, l;
    for (o.currentNode = t;l = e ? o.nextNode() : o.previousPONode(); ) {
      let a = n.get(l);
      if (a !== undefined) {
        s = a;
        break;
      }
      if (l.nodeName === "IMG" || l instanceof Text && A.test(l.data)) {
        s = true;
        break;
      }
      if (!N(l)) {
        r = !e || Qe.test(l.nodeName) && !je[l.nodeName];
        break;
      }
      i.push(l);
    }
    if (r)
      for (let a of i)
        n.set(a, s);
    return s;
  };
  var Ee = (o, t, e, n = { before: new WeakMap, after: new WeakMap }) => {
    let i = o.childNodes, s = o;
    for (;N(s); )
      s = s.parentNode;
    let r = new _(s, 5);
    for (let l = 0, a = i.length;l < a; l += 1) {
      let d = i[l], c = d.nodeName, u = je[c];
      if (d instanceof HTMLElement) {
        let f = d.childNodes.length;
        if (u)
          d = u(d, o, t);
        else if (Ot.test(c)) {
          o.removeChild(d), l -= 1, a -= 1;
          continue;
        } else if (!Qe.test(c) && !N(d)) {
          l -= 1, a += f - 1, o.replaceChild(T(d), d);
          continue;
        }
        f && Ee(d, t, e || c === "PRE", n);
      } else {
        if (d instanceof Text) {
          let f = d.data, p = !A.test(f.charAt(0)), m = !A.test(f.charAt(f.length - 1));
          if (e || !p && !m)
            continue;
          if (p && (f = f.replace(/^[ \t\r\n]+/g, Xe(r, d, false, n.before) ? " " : "")), m && f && (f = f.replace(/[ \t\r\n]+$/g, Xe(r, d, true, n.after) ? " " : "")), f) {
            d.data = f;
            continue;
          }
        }
        o.removeChild(d), l -= 1, a -= 1;
      }
    }
    return o;
  };
  var Se = (o) => {
    let t = o.childNodes, e = t.length;
    for (;e--; ) {
      let n = t[e];
      n instanceof Element && !W(n) ? (Se(n), N(n) && !n.firstChild && o.removeChild(n)) : n instanceof Text && !n.data && o.removeChild(n);
    }
  };
  var ae = (o, t, e) => {
    let n = o.querySelectorAll("BR"), i = [], s = n.length;
    for (let r = 0;r < s; r += 1)
      i[r] = te(n[r], e);
    for (;s--; ) {
      let r = n[s], l = r.parentNode;
      l && (i[s] ? N(l) || B(l, t) : E(r));
    }
  };
  var we = (o) => o.split("&").join("&amp;").split("<").join("&lt;").split(">").join("&gt;").split('"').join("&quot;");
  var ce = (o, t) => {
    let e = new _(t, 1, F);
    return e.currentNode = o, e;
  };
  var U = (o, t) => {
    let e = ce(o, t).previousNode();
    return e !== t ? e : null;
  };
  var M = (o, t) => {
    let e = ce(o, t).nextNode();
    return e !== t ? e : null;
  };
  var de = (o) => !o.textContent && !o.querySelector("IMG");
  var v = (o, t) => {
    let e = o.startContainer, n;
    if (N(e))
      n = U(e, t);
    else if (e !== t && e instanceof HTMLElement && F(e))
      n = e;
    else {
      let i = ge(e, o.startOffset);
      n = M(i, t);
    }
    return n && z(o, n, true) ? n : null;
  };
  var Z = (o, t) => {
    let e = o.endContainer, n;
    if (N(e))
      n = U(e, t);
    else if (e !== t && e instanceof HTMLElement && F(e))
      n = e;
    else {
      let i = Be(e, o.endOffset);
      if (!i || !t.contains(i)) {
        i = t;
        let s;
        for (;s = i.lastChild; )
          i = s;
      }
      n = U(i, t);
    }
    return n && z(o, n, true) ? n : null;
  };
  var Ye = (o) => o instanceof Text ? A.test(o.data) : o.nodeName === "IMG";
  var j = (o, t) => {
    let { startContainer: e, startOffset: n } = o, i;
    if (e instanceof Text) {
      let l = e.data;
      for (let a = n;a > 0; a -= 1)
        if (l.charAt(a - 1) !== "​")
          return false;
      i = e;
    } else if (i = Be(e, n), i && !t.contains(i) && (i = null), !i && (i = ge(e, n), i instanceof Text && i.length))
      return false;
    let s = v(o, t);
    if (!s)
      return false;
    let r = new _(s, 5, Ye);
    return r.currentNode = i, !r.previousNode();
  };
  var G = (o, t) => {
    let { endContainer: e, endOffset: n } = o, i;
    if (e instanceof Text) {
      let l = e.data, a = l.length;
      for (let d = n;d < a; d += 1)
        if (l.charAt(d) !== "​")
          return false;
      i = e;
    } else
      i = ge(e, n);
    let s = Z(o, t);
    if (!s)
      return false;
    let r = new _(s, 5, Ye);
    return r.currentNode = i, !r.nextNode();
  };
  var Ie = (o, t) => {
    let e = v(o, t), n = Z(o, t), i;
    e && n && (i = e.parentNode, o.setStart(i, Array.from(i.childNodes).indexOf(e)), i = n.parentNode, o.setEnd(i, Array.from(i.childNodes).indexOf(n) + 1));
  };
  function Q(o, t, e, n) {
    let i = document.createRange();
    return i.setStart(o, t), e && typeof n == "number" ? i.setEnd(e, n) : i.setEnd(o, t), i;
  }
  var X = (o, t) => {
    let { startContainer: e, startOffset: n, endContainer: i, endOffset: s } = o, r;
    if (e instanceof Text) {
      let a = e.parentNode;
      if (r = a.childNodes, n === e.length)
        n = Array.from(r).indexOf(e) + 1, o.collapsed && (i = a, s = n);
      else {
        if (n) {
          let d = e.splitText(n);
          i === e ? (s -= n, i = d) : i === a && (s += 1), e = d;
        }
        n = Array.from(r).indexOf(e);
      }
      e = a;
    } else
      r = e.childNodes;
    let l = r.length;
    n === l ? e.appendChild(t) : e.insertBefore(t, r[n]), e === i && (s += r.length - l), o.setStart(e, n), o.setEnd(i, s);
  };
  var Me = (o, t, e) => {
    let n = document.createDocumentFragment();
    if (o.collapsed)
      return n;
    t || (t = o.commonAncestorContainer), t instanceof Text && (t = t.parentNode);
    let { startContainer: i, startOffset: s } = o, r = I(o.endContainer, o.endOffset, t, e), l = 0, a = I(i, s, t, e);
    for (;a && a !== r; ) {
      let d = a.nextSibling;
      n.appendChild(a), a = d;
    }
    return a = r && r.previousSibling, a && a instanceof Text && r instanceof Text && (l = a.length, a.appendData(r.data), E(r), r = a), o.setStart(i, s), r ? o.setEnd(r, l) : o.setEnd(t, t.childNodes.length), x(t), n;
  };
  var Ve = (o, t, e) => {
    o.currentNode = e;
    let n;
    for (;n = o[t](); ) {
      if (n instanceof Text || W(n))
        return n;
      if (!N(n))
        return null;
    }
    return null;
  };
  var P = (o, t) => {
    let e = v(o, t), n = Z(o, t), i = e !== n;
    e && n && (C(o), $(o, e, n, t));
    let s = Me(o, null, t);
    C(o), i && (n = Z(o, t), e && n && e !== n && V(e, n, o, t)), e && x(e);
    let r = t.firstChild;
    (!r || r.nodeName === "BR") && (x(t), t.firstChild && o.selectNodeContents(t.firstChild)), o.collapse(true);
    let { startContainer: l, startOffset: a } = o, d = new _(t, 5), c = l, u = a;
    (!(c instanceof Text) || u === c.data.length) && (c = Ve(d, "nextNode", c), u = 0);
    let f = l, p = a - 1;
    (!(f instanceof Text) || p === -1) && (f = Ve(d, "previousPONode", c || (l instanceof Text ? l : l.childNodes[a] || l)), f instanceof Text && (p = f.data.length));
    let m = null, S = 0;
    return c instanceof Text && c.data.charAt(u) === " " && j(o, t) ? (m = c, S = u) : f instanceof Text && f.data.charAt(p) === " " && (c instanceof Text && c.data.charAt(u) === " " || G(o, t)) && (m = f, S = p), m && m.replaceData(S, 1, " "), o.setStart(l, a), o.collapse(true), s;
  };
  var Je = (o, t, e) => {
    let n = t.firstChild && N(t.firstChild), i;
    for (B(t, e), i = t;i = M(i, e); )
      x(i);
    o.collapsed || P(o, e), C(o), o.collapse(false);
    let s = g(o.endContainer, e, "BLOCKQUOTE") || e, r = v(o, e), l = null, a = M(t, t), d = !n && !!r && de(r);
    if (r && a && !d && !g(a, t, "PRE") && !g(a, t, "TABLE")) {
      $(o, r, r, e), o.collapse(true);
      let { endContainer: c, endOffset: u } = o;
      if (ae(r, e, false), N(c)) {
        let f = I(c, u, U(c, e) || e, e);
        c = f.parentNode, u = Array.from(c.childNodes).indexOf(f);
      }
      if (u !== L(c))
        for (l = document.createDocumentFragment();i = c.childNodes[u]; )
          l.appendChild(i);
      V(c, a, o, e), c === e ? o.setEnd(e, L(e)) : (u = Array.from(c.parentNode.childNodes).indexOf(c) + 1, c = c.parentNode, o.setEnd(c, u));
    }
    if (L(t)) {
      d && r && (o.setEndBefore(r), o.collapse(false), E(r)), s.contains(o.endContainer) || (e.contains(o.endContainer) || (o.setEnd(e, L(e)), o.collapse(false)), s = g(o.endContainer, e, "BLOCKQUOTE") || e), $(o, s, s, e);
      let c = I(o.endContainer, o.endOffset, s, e), u = c ? c.previousSibling : s.lastChild;
      s.insertBefore(t, c), c ? o.setEndBefore(c) : o.setEnd(s, L(s)), r = Z(o, e), C(o);
      let { endContainer: f, endOffset: p } = o;
      c && K(c) && H(c, e), c = u && u.nextSibling, c && K(c) && H(c, e), o.setEnd(f, p);
    }
    if (l && r) {
      let c = o.cloneRange();
      x(l), V(r, l, c, e), o.setEnd(c.endContainer, c.endOffset);
    }
    C(o);
  };
  var Te = (o) => {
    if (o.collapsed)
      return "";
    let { startContainer: t, endContainer: e } = o, n = new _(o.commonAncestorContainer, 5, (a) => z(o, a, true));
    n.currentNode = t;
    let i = t, s = "", r = false, l;
    for ((!(i instanceof Element) && !(i instanceof Text) || !n.filter(i)) && (i = n.nextNode());i; )
      i instanceof Text ? (l = i.data, l && /\S/.test(l) && (i === e && (l = l.slice(0, o.endOffset)), i === t && (l = l.slice(o.startOffset)), s += l, r = true)) : (i.nodeName === "BR" || r && !N(i)) && (s += `
`, r = false), i = n.nextNode();
    return s = s.replace(/ /g, " "), s;
  };
  var He = Array.prototype.indexOf;
  var et = (o, t, e, n, i) => {
    let s = i ? "" : Te(o), r = v(o, t), l = Z(o, t), a = o.commonAncestorContainer, d = t;
    r === l && r?.contains(a) && (d = r);
    let c;
    for (e ? (c = P(o, t), a.isConnected || (a = o.commonAncestorContainer)) : c = o.cloneContents();a && !(a instanceof Element); )
      a = a.parentNode;
    for (;a && a !== d; ) {
      let f = a.cloneNode(false);
      f.appendChild(c), c = f, a = a.parentNode;
    }
    let u;
    if (c.childNodes.length === 1 && c.childNodes[0] instanceof Text)
      s = c.childNodes[0].data.replace(/ /g, " "), u = undefined;
    else {
      let f = h("DIV");
      f.appendChild(c), u = f.innerHTML, n && (u = n(u));
    }
    return i && u !== undefined && (s = i(u)), s === u && (u = undefined), ue && (s = s.replace(/\r?\n/g, `\r
`)), u && (u = "<!-- squire -->" + u), [s, u];
  };
  var tt = (o, t, e, n, i, s, r) => {
    let l = o.clipboardData;
    if (re || !l)
      return false;
    let [a, d] = et(t, e, n, i, s);
    return o.preventDefault(), !r && d && l.setData("text/html", d), l.setData("text/plain", a), true;
  };
  var nt = function(o) {
    let t = this.getSelection(), e = this._root;
    if (t.collapsed) {
      o.preventDefault();
      return;
    }
    this.saveUndoState(t), tt(o, t, e, true, this._config.willCutCopy, this._config.toPlainText, false) || setTimeout(() => {
      try {
        this._ensureBottomLine();
      } catch (i) {
        this._config.didError(i);
      }
    }, 0), this.setSelection(t);
  };
  var ot = function(o) {
    tt(o, this.getSelection(), this._root, false, this._config.willCutCopy, this._config.toPlainText, false);
  };
  var Pe = function(o) {
    this._isShiftDown = o.shiftKey;
  };
  var it = function(o) {
    let t = o.clipboardData, e = t?.items, n = this._isShiftDown || !!g(this.getSelection().commonAncestorContainer, this._root, "PRE"), i = false, s = false, r = null, l = null;
    if (e) {
      let R = e.length;
      for (;R--; ) {
        let O = e[R], D = O.type;
        D === "text/html" ? l = O : D === "text/plain" || D === "text/uri-list" ? r = O : D === "text/rtf" ? i = true : /^image\/.*/.test(D) && (s = true);
      }
      if (s && !(i && l) && !r) {
        o.preventDefault(), this.fireEvent("pasteImage", { clipboardData: t });
        return;
      }
      if (!re) {
        o.preventDefault(), l && (!n || !r) ? l.getAsString((O) => {
          this.insertHTML(O, true);
        }) : r && r.getAsString((O) => {
          let D = this.getSelection();
          if (!D.collapsed && A.test(D.toString())) {
            let J = this.linkRegExp.exec(O);
            if (!!J && J[0].length === O.length) {
              let pt = J[1] ? /^(?:ht|f)tps?:/i.test(J[1]) ? J[1] : "http://" + J[1] : "mailto:" + J[0];
              this.makeLink(pt);
              return;
            }
          }
          this.insertPlainText(O, true);
        });
        return;
      }
    }
    let a = t?.types;
    if (!re && a && (He.call(a, "text/html") > -1 || !We && He.call(a, "text/plain") > -1 && He.call(a, "text/rtf") < 0)) {
      o.preventDefault();
      let R;
      !n && (R = t.getData("text/html")) ? this.insertHTML(R, true) : ((R = t.getData("text/plain")) || (R = t.getData("text/uri-list"))) && this.insertPlainText(R, true);
      return;
    }
    let d = document.body, c = this.getSelection(), { startContainer: u, startOffset: f, endContainer: p, endOffset: m } = c, S = h("DIV", { contenteditable: "true", style: "position:fixed; overflow:hidden; top:0; right:100%; width:1px; height:1px;" });
    d.appendChild(S), c.selectNodeContents(S), this.setSelection(c), setTimeout(() => {
      try {
        let R = "", O = S, D;
        for (;S = O; )
          O = S.nextSibling, E(S), D = S.firstChild, D && D === S.lastChild && D instanceof HTMLDivElement && (S = D), R += S.innerHTML;
        this.setSelection(Q(u, f, p, m)), R && this.insertHTML(R, true);
      } catch (R) {
        this._config.didError(R);
      }
    }, 0);
  };
  var st = function() {
    let o = this.getSelection();
    o && !o.collapsed && this._root.contains(o.commonAncestorContainer) ? this._dragRange = o.cloneRange() : this._dragRange = null;
  };
  var rt = function() {
    this._dragRange = null;
  };
  var Dt = (o, t, e) => {
    let n = null, i = document;
    if (i.caretPositionFromPoint) {
      let s = i.caretPositionFromPoint(o, t);
      s && (n = document.createRange(), n.setStart(s.offsetNode, s.offset), n.collapse(true));
    } else
      i.caretRangeFromPoint && (n = i.caretRangeFromPoint(o, t));
    return n && !e.contains(n.commonAncestorContainer) ? null : n;
  };
  var At = (o, t) => o.compareBoundaryPoints(Range.START_TO_START, t) >= 0 && o.compareBoundaryPoints(Range.END_TO_END, t) <= 0;
  var lt = function(o) {
    let t = o.dataTransfer;
    if (!t)
      return;
    let e = t.types, n = false, i = false;
    for (let c = 0, u = e.length;c < u; c += 1)
      switch (e[c]) {
        case "text/plain":
          n = true;
          break;
        case "text/html":
          i = true;
          break;
      }
    if (!n && !i)
      return;
    o.preventDefault();
    let s = this._root, r = Dt(o.clientX, o.clientY, s), l = this._dragRange;
    if (this._dragRange = null, !r)
      return;
    let a, d;
    if (l) {
      if (At(r, l))
        return;
      this._recordUndoState(l, this._isInUndoState);
      let c = document.createComment("");
      r.insertNode(c), this._getRangeAndRemoveBookmark(l), [a, d] = et(l, s, t.dropEffect !== "copy", this._config.willCutCopy, this._config.toPlainText), c.replaceWith(h("INPUT", { id: this.startSelectionId, type: "hidden" }), h("INPUT", { id: this.endSelectionId, type: "hidden" })), this._getRangeAndRemoveBookmark(r), me();
    } else
      this.saveUndoState(r), i ? d = t.getData("text/html") : a = t.getData("text/plain");
    this.setSelection(r), d !== undefined ? this.insertHTML(d, true) : a !== undefined && this.insertPlainText(a, true);
  };
  var Fe = (o, t, e) => {
    t.preventDefault(), o.splitBlock(t.shiftKey, e);
  };
  var oe = (o, t) => {
    try {
      t || (t = o.getSelection());
      let e = t.startContainer;
      e instanceof Text && (e = e.parentNode);
      let n = e;
      for (;N(n) && (!n.textContent || n.textContent === "​"); )
        e = n, n = e.parentNode;
      e !== n && (t.setStart(n, Array.from(n.childNodes).indexOf(e)), t.collapse(true), n.removeChild(e), F(n) || (n = U(n, o._root) || o._root), x(n), C(t)), e === o._root && (e = e.firstChild) && e.nodeName === "BR" && E(e), o._ensureBottomLine(), o.setSelection(t), o._updatePath(t, true);
    } catch (e) {
      o._config.didError(e);
    }
  };
  var _e = (o, t) => {
    let e;
    for (;(e = o.parentNode) && !(e === t || e.isContentEditable); )
      o = e;
    E(o);
  };
  var Ce = (o, t, e) => {
    if (g(t, o._root, "A"))
      return;
    let n = t.data || "", i = Math.max(n.lastIndexOf(" ", e - 1), n.lastIndexOf(" ", e - 1)) + 1, s = n.slice(i, e), r = o.linkRegExp.exec(s);
    if (r) {
      let l = o.getSelection();
      o._docWasChanged(), o._recordUndoState(l), o._getRangeAndRemoveBookmark(l);
      let a = i + r.index, d = a + r[0].length, c = l.startContainer === t, u = l.startOffset - d;
      a && (t = t.splitText(a));
      let f = o._config.tagAttributes.a, p = h("A", Object.assign({ href: r[1] ? /^(?:ht|f)tps?:/i.test(r[1]) ? r[1] : "http://" + r[1] : "mailto:" + r[0] }, f));
      p.textContent = n.slice(a, d), t.parentNode.insertBefore(p, t), t.data = n.slice(d), c && (l.setStart(t, u), l.setEnd(t, u)), o.setSelection(l);
    }
  };
  var at = (o, t, e) => {
    let n = o._root;
    if (o._removeZWS(), o.saveUndoState(e), !e.collapsed)
      t.preventDefault(), P(e, n), oe(o, e);
    else if (j(e, n)) {
      t.preventDefault();
      let i = v(e, n);
      if (!i)
        return;
      let s = i;
      B(s.parentNode, n);
      let r = U(s, n);
      if (r) {
        if (!r.isContentEditable) {
          _e(r, n);
          return;
        }
        for (V(r, s, e, n), s = r.parentNode;s !== n && !s.nextSibling; )
          s = s.parentNode;
        s !== n && (s = s.nextSibling) && H(s, n), o.setSelection(e);
      } else if (s) {
        if (g(s, n, "UL") || g(s, n, "OL")) {
          o.decreaseListLevel(e);
          return;
        } else if (g(s, n, "BLOCKQUOTE")) {
          o.removeQuote(e);
          return;
        }
        o.setSelection(e), o._updatePath(e, true);
      }
    } else {
      C(e);
      let { startContainer: i, startOffset: s } = e, r = i.parentNode;
      i instanceof Text && r instanceof HTMLAnchorElement && s && r.href.includes(i.data) ? (i.deleteData(s - 1, 1), o.setSelection(e), o.removeLink(), t.preventDefault()) : (o.setSelection(e), setTimeout(() => {
        oe(o);
      }, 0));
    }
  };
  var ct = (o, t, e) => {
    let n = o._root, i, s, r, l, a, d;
    if (o._removeZWS(), o.saveUndoState(e), !e.collapsed)
      t.preventDefault(), P(e, n), oe(o, e);
    else if (G(e, n)) {
      if (t.preventDefault(), i = v(e, n), !i)
        return;
      if (B(i.parentNode, n), s = M(i, n), s) {
        if (!s.isContentEditable) {
          _e(s, n);
          return;
        }
        for (V(i, s, e, n), s = i.parentNode;s !== n && !s.nextSibling; )
          s = s.parentNode;
        s !== n && (s = s.nextSibling) && H(s, n), o.setSelection(e), o._updatePath(e, true);
      }
    } else {
      if (r = e.cloneRange(), $(e, n, n, n), l = e.endContainer, a = e.endOffset, l instanceof Element && (d = l.childNodes[a], d && d.nodeName === "IMG")) {
        t.preventDefault(), E(d), C(e), oe(o, e);
        return;
      }
      o.setSelection(r), setTimeout(() => {
        oe(o);
      }, 0);
    }
  };
  var dt = (o, t, e) => {
    let n = o._root;
    if (o._removeZWS(), e.collapsed && j(e, n)) {
      let i = v(e, n), s;
      for (;s = i.parentNode; ) {
        if (s.nodeName === "UL" || s.nodeName === "OL") {
          t.preventDefault(), o.increaseListLevel(e);
          break;
        }
        i = s;
      }
    }
  };
  var ft = (o, t, e) => {
    let n = o._root;
    if (o._removeZWS(), e.collapsed && j(e, n)) {
      let i = e.startContainer;
      (g(i, n, "UL") || g(i, n, "OL")) && (t.preventDefault(), o.decreaseListLevel(e));
    }
  };
  var ut = (o, t, e) => {
    let n, i = o._root;
    if (o._recordUndoState(e), o._getRangeAndRemoveBookmark(e), !e.collapsed)
      P(e, i), o._ensureBottomLine(), o.setSelection(e), o._updatePath(e, true);
    else if (G(e, i)) {
      let s = v(e, i);
      if (s && s.nodeName !== "PRE") {
        let r = s.textContent?.trimEnd().replace("​", "");
        if (r === "*" || r === "1.") {
          t.preventDefault(), o.insertPlainText(" ", false), o._docWasChanged(), o.saveUndoState(e);
          let l = new _(s, 4), a;
          for (;a = l.nextNode(); )
            E(a);
          r === "*" ? o.makeUnorderedList() : o.makeOrderedList();
          return;
        }
      }
    }
    if (n = e.endContainer, e.endOffset === L(n))
      do
        if (n.nodeName === "A") {
          e.setStartAfter(n);
          break;
        }
      while (!n.nextSibling && (n = n.parentNode) && n !== i);
    if (o._config.addLinks) {
      let s = e.cloneRange();
      C(s);
      let { startContainer: r, startOffset: l } = s;
      setTimeout(() => {
        Ce(o, r, l);
      }, 0);
    }
    o.setSelection(e);
  };
  var ht = function(o) {
    if (o.defaultPrevented || o.isComposing)
      return;
    let t = o.key, e = "", n = o.code;
    /^Digit\d$/.test(n) && (t = n.slice(-1)), t !== "Backspace" && t !== "Delete" && (o.altKey && (e += "Alt-"), o.ctrlKey && (e += "Ctrl-"), o.metaKey && (e += "Meta-"), o.shiftKey && (e += "Shift-")), ue && o.shiftKey && t === "Delete" && (e += "Shift-"), t = e + t;
    let i = this.getSelection(), s = this._keyHandlers[t];
    s ? s(this, o, i) : !i.collapsed && !o.ctrlKey && !o.metaKey && t.length === 1 && (this.saveUndoState(i), P(i, this._root), this._ensureBottomLine(), this.setSelection(i), this._updatePath(i, true));
  };
  var b = { Backspace: at, Delete: ct, Tab: dt, "Shift-Tab": ft, " ": ut, ArrowLeft(o) {
    o._removeZWS();
  }, ArrowRight(o, t, e) {
    o._removeZWS();
    let n = o.getRoot();
    if (G(e, n)) {
      C(e);
      let i = e.endContainer;
      do
        if (i.nodeName === "CODE") {
          let s = i.nextSibling;
          if (!(s instanceof Text) || s.length === 0) {
            let r = document.createTextNode(" ");
            i.parentNode.insertBefore(r, s), s = r;
          }
          e.setStart(s, 1), o.setSelection(e), t.preventDefault();
          break;
        }
      while (!i.nextSibling && (i = i.parentNode) && i !== n);
    }
  } };
  ze || (b.Enter = Fe, b["Shift-Enter"] = Fe);
  !fe && !be && (b.PageUp = (o) => {
    o.moveCursorToStart();
  }, b.PageDown = (o) => {
    o.moveCursorToEnd();
  });
  var se = (o, t) => (t = t || null, (e, n) => {
    n.preventDefault();
    let i = e.getSelection();
    e.hasFormat(o, null, i) ? e.changeFormat(null, { tag: o }, i) : e.changeFormat({ tag: o }, t, i);
  });
  b[y + "b"] = se("B");
  b[y + "i"] = se("I");
  b[y + "u"] = se("U");
  b[y + "Shift-7"] = se("S");
  b[y + "Shift-5"] = se("SUB", { tag: "SUP" });
  b[y + "Shift-6"] = se("SUP", { tag: "SUB" });
  b[y + "Shift-8"] = (o, t) => {
    t.preventDefault();
    let e = o.getPath();
    /(?:^|>)UL/.test(e) ? o.removeList() : o.makeUnorderedList();
  };
  b[y + "Shift-9"] = (o, t) => {
    t.preventDefault();
    let e = o.getPath();
    /(?:^|>)OL/.test(e) ? o.removeList() : o.makeOrderedList();
  };
  b[y + "["] = (o, t) => {
    t.preventDefault();
    let e = o.getPath();
    /(?:^|>)BLOCKQUOTE/.test(e) || !/(?:^|>)[OU]L/.test(e) ? o.decreaseQuoteLevel() : o.decreaseListLevel();
  };
  b[y + "]"] = (o, t) => {
    t.preventDefault();
    let e = o.getPath();
    /(?:^|>)BLOCKQUOTE/.test(e) || !/(?:^|>)[OU]L/.test(e) ? o.increaseQuoteLevel() : o.increaseListLevel();
  };
  b[y + "d"] = (o, t) => {
    t.preventDefault(), o.toggleCode();
  };
  b[y + "z"] = (o, t) => {
    t.preventDefault(), o.undo();
  };
  b[y + "y"] = b[y + "Shift-z"] = b[y + "Shift-Z"] = (o, t) => {
    t.preventDefault(), o.redo();
  };
  var qe = 8;
  var mt = 40;
  var Ue = 1200;
  var wt = [{ pos: "nw", cursor: "nwse-resize" }, { pos: "n", cursor: "ns-resize" }, { pos: "ne", cursor: "nesw-resize" }, { pos: "e", cursor: "ew-resize" }, { pos: "se", cursor: "nwse-resize" }, { pos: "s", cursor: "ns-resize" }, { pos: "sw", cursor: "nesw-resize" }, { pos: "w", cursor: "ew-resize" }];
  var It = { ArrowUp: (o, t, e) => {
    let n = v(t, e);
    if (n) {
      let i = U(n, e);
      i && (t.selectNodeContents(i), t.collapse(false), o.setSelection(t).focus());
    }
  }, ArrowDown: (o, t, e) => {
    let n = v(t, e);
    if (n) {
      let i = M(n, e);
      i && (t.selectNodeContents(i), t.collapse(true), o.setSelection(t).focus());
    }
  }, Delete: (o, t) => {
    o.replaceWithBlankLine(t);
  }, Backspace: (o, t) => {
    o.replaceWithBlankLine(t);
  } };
  var ve = class {
    constructor(t, e) {
      this._currentImage = null;
      this._resizeContainer = null;
      this._handles = null;
      this._currentHandle = null;
      this._startX = 0;
      this._startY = 0;
      this._startWidth = 0;
      this._startHeight = 0;
      this._maxWidth = Ue;
      this._originalRatio = 1;
      this._editor = e, this._root = t, document.addEventListener("click", this), e.addEventListener("drop", this);
    }
    destroy() {
      this._deselectImage(), this._editor.removeEventListener("drop", this), document.removeEventListener("click", this);
    }
    handleEvent(t) {
      switch (t.type) {
        case "click":
          this._onClick(t);
          break;
        case "pointerdown":
          this._onPointerDown(t);
          break;
        case "pointermove":
          this._onPointerMove(t);
          break;
        case "pointercancel":
        case "pointerup":
          this._onPointerUp(t);
          break;
        case "keydown":
          this._onKeyDown(t);
          break;
        case "drop":
          this._deselectImage();
          break;
      }
    }
    _onClick(t) {
      let e = t.target;
      e.nodeName === "IMG" && this._root.contains(e) ? (t.stopPropagation(), this._selectImage(e)) : this._currentImage && this._handles && !this._handles.some((n) => n.element === e) && this._deselectImage();
    }
    _deselectImage() {
      this._currentImage && (document.removeEventListener("keydown", this, true), this._currentHandle && this._onPointerUp({ preventDefault() {}, target: this._currentHandle.element }), this._handles && this._handles.forEach(({ element: t }) => t.removeEventListener("pointerdown", this)), this._resizeContainer && this._resizeContainer.remove(), this._currentImage.removeAttribute("tabindex"), this._handles = null, this._resizeContainer = null, this._currentImage = null);
    }
    _selectImage(t) {
      if (this._currentImage === t)
        return;
      this._deselectImage(), this._root.blur();
      let e = wt.map(({ pos: s, cursor: r }) => {
        let l = qe / 2, a = "";
        switch (s) {
          case "nw":
            a = `left: -${l}px; top: -${l}px;`;
            break;
          case "n":
            a = `left: calc(50% - ${l}px); top: -${l}px;`;
            break;
          case "ne":
            a = `right: -${l}px; top: -${l}px;`;
            break;
          case "e":
            a = `right: -${l}px; top: calc(50% - ${l}px);`;
            break;
          case "se":
            a = `right: -${l}px; bottom: -${l}px;`;
            break;
          case "s":
            a = `left: calc(50% - ${l}px); bottom: -${l}px;`;
            break;
          case "sw":
            a = `left: -${l}px; bottom: -${l}px;`;
            break;
          case "w":
            a = `left: -${l}px; top: calc(50% - ${l}px);`;
            break;
        }
        let d = h("div", { class: `squire-resize-handle squire-resize-handle-${s}`, style: `
                    position: absolute;
                    width: ${qe}px;
                    height: ${qe}px;
                    background: #0067b9;
                    border: 1px solid #fff;
                    cursor: ${r};
                    pointer-events: auto;
                    touch-action: none;
                    box-shadow: 0 1px 3px rgba(0,0,0,0.3);
                    ${a}
                ` });
        return d.addEventListener("pointerdown", this), { element: d, cursor: r, position: s };
      }), n = h("div", { class: "squire-image-resize-container", style: "position: absolute; pointer-events: none; z-index: 1000;" }, e.map((s) => s.element));
      this._currentImage = t, this._resizeContainer = n, this._handles = e, this._root.appendChild(this._resizeContainer);
      let i = t.naturalWidth;
      this._originalRatio = i / t.naturalHeight, this._maxWidth = Math.min(i * 2, t.parentElement ? t.parentElement.offsetWidth : Ue, Ue), this._positionResizeContainer(), t.tabIndex = -1, t.focus(), document.addEventListener("keydown", this, true);
    }
    _positionResizeContainer() {
      let t = this._resizeContainer, e = this._root, n = this._currentImage;
      if (!t || !n)
        return;
      let i = e.getBoundingClientRect(), s = n.getBoundingClientRect(), r = s.top - i.top + e.scrollTop, l = s.left - i.left + e.scrollLeft, { width: a, height: d } = s;
      t.style.top = r + "px", t.style.left = l + "px", t.style.width = a + "px", t.style.height = d + "px";
    }
    _onPointerDown(t) {
      if (this._currentHandle || !this._handles)
        return;
      let e = t.target, n = this._handles.find((r) => r.element === e) || null;
      if (!n)
        return;
      let i = this._currentImage;
      if (!i)
        return;
      t.preventDefault(), t.stopPropagation(), e.addEventListener("pointermove", this), e.addEventListener("pointerup", this), e.addEventListener("pointercancel", this), e.setPointerCapture(t.pointerId), this._currentHandle = n, this._startX = t.clientX, this._startY = t.clientY;
      let s = getComputedStyle(i);
      this._startWidth = parseFloat(s.width), this._startHeight = parseFloat(s.height), document.body.style.cursor = n.cursor;
    }
    _onPointerMove(t) {
      t.preventDefault();
      let e = this._currentHandle, n = this._currentImage;
      if (!e || !n)
        return;
      let i = t.clientX - this._startX, s = t.clientY - this._startY, r = this._maxWidth, l = this._originalRatio, a = this._startWidth, d = this._startHeight;
      switch (e.position) {
        case "sw":
        case "nw":
        case "w":
          a -= 2 * i;
          break;
        case "se":
        case "ne":
        case "e":
          a += 2 * i;
          break;
        case "n":
          d -= s, a = d * l;
          break;
        case "s":
          d += s, a = d * l;
          break;
      }
      a < mt ? a = mt : a > r && (a = r);
      let c = n.style;
      c.width = a + "px", c.height = "auto", this._positionResizeContainer();
    }
    _onPointerUp(t) {
      t.preventDefault();
      let e = t.target;
      e && (e.removeEventListener("pointermove", this), e.removeEventListener("pointerup", this), e.removeEventListener("pointercancel", this)), this._currentHandle = null, document.body.style.cursor = "";
    }
    _onKeyDown(t) {
      t.preventDefault(), t.stopPropagation();
      let e = It[t.key];
      if (!e)
        return;
      let n = this._currentImage;
      if (!n)
        return;
      let i = this._editor, s = this._root;
      this._deselectImage();
      let r = i.getSelection();
      r.selectNode(n), e(i, r, s);
    }
  };
  var xe = class {
    constructor(t, e) {
      this.customEvents = new Set(["pathChange", "select", "input", "pasteImage", "undoStateChange"]);
      this.startSelectionId = "squire-selection-start";
      this.endSelectionId = "squire-selection-end";
      this.linkRegExp = /\b(?:((?:(?:ht|f)tps?:\/\/|www\d{0,3}[.]|[a-z0-9][a-z0-9.\-]{0,252}[.][a-z]{2,}\/)(?:[^\s()<>]|\([^\s()<>]+\))+(?:[^\s?&`!()\[\]{};:'".,<>«»“”‘’]|\([^\s()<>]+\)))|([\w\-.%+]{1,64}@(?:[\w\-]+\.)+[a-z]{2,}\b(?:[?][^&?\s]+=[^\s?&`!()\[\]{};:'".,<>«»“”‘’]+(?:&[^&?\s]+=[^\s?&`!()\[\]{};:'".,<>«»“”‘’]+)*)?))/i;
      this.tagAfterSplit = { DT: "DD", DD: "DT", LI: "LI", PRE: "PRE" };
      this._root = t, this._config = this._makeConfig(e), this._isFocused = false, this._lastSelection = Q(t, 0), this._willRestoreSelection = false, this._mayHaveZWS = false, this._lastAnchorNode = null, this._lastFocusNode = null, this._lastPathRange = null, this._path = "", this._events = new Map, this._undoIndex = -1, this._undoStack = [], this._undoStackLength = 0, this._isInUndoState = false, this._ignoreChange = false, this._ignoreAllChanges = false, this.addEventListener("selectionchange", this._updatePathOnEvent), this.addEventListener("blur", this._enableRestoreSelection), this.addEventListener("mousedown", this._disableRestoreSelection), this.addEventListener("touchstart", this._disableRestoreSelection), this.addEventListener("focus", this._restoreSelection), this.addEventListener("blur", this._removeZWS), this._isShiftDown = false, this.addEventListener("cut", nt), this.addEventListener("copy", ot), this.addEventListener("paste", it), this._dragRange = null, this.addEventListener("dragstart", st), this.addEventListener("dragend", rt), this.addEventListener("drop", lt), this.addEventListener("keydown", Pe), this.addEventListener("keyup", Pe), this.addEventListener("keydown", ht), this._keyHandlers = Object.create(b);
      let n = new MutationObserver(() => this._docWasChanged());
      n.observe(t, { childList: true, attributes: true, characterData: true, subtree: true }), this._mutation = n, t.setAttribute("contenteditable", "true"), this.addEventListener("beforeinput", this._beforeInput), this._imageResizer = new ve(t, this), this.setHTML("");
    }
    destroy() {
      this._events.forEach((t, e) => {
        this.removeEventListener(e);
      }), this._mutation.disconnect(), this._imageResizer.destroy(), this._undoIndex = -1, this._undoStack = [], this._undoStackLength = 0;
    }
    _makeConfig(t) {
      let e = { blockTag: "DIV", blockAttributes: null, tagAttributes: {}, classNames: { color: "color", fontFamily: "font", fontSize: "size", highlight: "highlight" }, undo: { documentSizeThreshold: -1, undoLimit: -1 }, addLinks: true, willCutCopy: null, toPlainText: null, sanitizeToDOMFragment: (n) => {
        let i = DOMPurify.sanitize(n, { ALLOW_UNKNOWN_PROTOCOLS: true, WHOLE_DOCUMENT: false, RETURN_DOM: true, RETURN_DOM_FRAGMENT: true, FORCE_BODY: false });
        return i ? document.importNode(i, true) : document.createDocumentFragment();
      }, didError: (n) => console.log(n) };
      return t && (Object.assign(e, t), e.blockTag = e.blockTag.toUpperCase()), e;
    }
    setKeyHandler(t, e) {
      return this._keyHandlers[t] = e, this;
    }
    _beforeInput(t) {
      switch (t.inputType) {
        case "insertLineBreak":
          t.preventDefault(), this.splitBlock(true);
          break;
        case "insertParagraph":
          t.preventDefault(), this.splitBlock(false);
          break;
        case "insertOrderedList":
          t.preventDefault(), this.makeOrderedList();
          break;
        case "insertUnoderedList":
          t.preventDefault(), this.makeUnorderedList();
          break;
        case "historyUndo":
          t.preventDefault(), this.undo();
          break;
        case "historyRedo":
          t.preventDefault(), this.redo();
          break;
        case "formatBold":
          t.preventDefault(), this.bold();
          break;
        case "formatItalic":
          t.preventDefault(), this.italic();
          break;
        case "formatUnderline":
          t.preventDefault(), this.underline();
          break;
        case "formatStrikeThrough":
          t.preventDefault(), this.strikethrough();
          break;
        case "formatSuperscript":
          t.preventDefault(), this.superscript();
          break;
        case "formatSubscript":
          t.preventDefault(), this.subscript();
          break;
        case "formatJustifyFull":
        case "formatJustifyCenter":
        case "formatJustifyRight":
        case "formatJustifyLeft": {
          t.preventDefault();
          let e = t.inputType.slice(13).toLowerCase();
          e === "full" && (e = "justify"), this.setTextAlignment(e);
          break;
        }
        case "formatRemove":
          t.preventDefault(), this.removeAllFormatting();
          break;
        case "formatSetBlockTextDirection": {
          t.preventDefault();
          let e = t.data;
          e === "null" && (e = null), this.setTextDirection(e);
          break;
        }
        case "formatBackColor":
          t.preventDefault(), this.setHighlightColor(t.data);
          break;
        case "formatFontColor":
          t.preventDefault(), this.setTextColor(t.data);
          break;
        case "formatFontName":
          t.preventDefault(), this.setFontFace(t.data);
          break;
      }
    }
    handleEvent(t) {
      this.fireEvent(t.type, t);
    }
    fireEvent(t, e) {
      let n = this._events.get(t);
      if (/^(?:focus|blur)/.test(t)) {
        let i = this._root === document.activeElement;
        if (t === "focus") {
          if (!i || this._isFocused)
            return this;
          this._isFocused = true;
        } else {
          if (i || !this._isFocused)
            return this;
          this._isFocused = false;
        }
      }
      if (n) {
        let i = e instanceof Event ? e : new CustomEvent(t, { detail: e });
        n = n.slice();
        for (let s of n)
          try {
            "handleEvent" in s ? s.handleEvent(i) : s.call(this, i);
          } catch (r) {
            this._config.didError(r);
          }
      }
      return this;
    }
    addEventListener(t, e) {
      let n = this._events.get(t), i = this._root;
      return n || (n = [], this._events.set(t, n), this.customEvents.has(t) || (t === "selectionchange" && (i = document), i.addEventListener(t, this, true))), n.push(e), this;
    }
    removeEventListener(t, e) {
      let n = this._events.get(t), i = this._root;
      if (n) {
        if (e) {
          let s = n.length;
          for (;s--; )
            n[s] === e && n.splice(s, 1);
        } else
          n.length = 0;
        n.length || (this._events.delete(t), this.customEvents.has(t) || (t === "selectionchange" && (i = document), i.removeEventListener(t, this, true)));
      }
      return this;
    }
    focus() {
      return this._root.focus({ preventScroll: true }), this;
    }
    blur() {
      return this._root.blur(), this;
    }
    _enableRestoreSelection() {
      this._willRestoreSelection = true;
    }
    _disableRestoreSelection() {
      this._willRestoreSelection = false;
    }
    _restoreSelection() {
      this._willRestoreSelection && this.setSelection(this._lastSelection);
    }
    _removeZWS() {
      this._mayHaveZWS && (le(this._root), this._mayHaveZWS = false);
    }
    _saveRangeToBookmark(t) {
      let e = h("INPUT", { id: this.startSelectionId, type: "hidden" }), n = h("INPUT", { id: this.endSelectionId, type: "hidden" }), i;
      X(t, e), t.collapse(false), X(t, n), e.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_PRECEDING && (e.id = this.endSelectionId, n.id = this.startSelectionId, i = e, e = n, n = i), t.setStartAfter(e), t.setEndBefore(n);
    }
    _getRangeAndRemoveBookmark(t) {
      let e = this._root, n = e.querySelectorAll("#" + this.startSelectionId), i = e.querySelectorAll("#" + this.endSelectionId), s = n[0], r = i[0];
      if (s && r && s.compareDocumentPosition(r) & Node.DOCUMENT_POSITION_FOLLOWING) {
        let l = s.parentNode, a = r.parentNode, d = Array.from(l.childNodes).indexOf(s), c = Array.from(a.childNodes).indexOf(r);
        l === a && (c -= 1), s.remove(), r.remove(), t || (t = document.createRange()), t.setStart(l, d), t.setEnd(a, c), ne(l, t), l !== a && ne(a, t), t.collapsed && (l = t.startContainer, l instanceof Text && (a = l.childNodes[t.startOffset], (!a || !(a instanceof Text)) && (a = l.childNodes[t.startOffset - 1]), a && a instanceof Text && (t.setStart(a, 0), t.collapse(true))));
      }
      for (let l = 0;l < n.length; l += 1)
        n[l].remove();
      for (let l = 0;l < i.length; l += 1)
        i[l].remove();
      return t || null;
    }
    getSelection() {
      let t = window.getSelection(), e = this._root, n = null;
      if (this._isFocused && t && t.rangeCount) {
        n = t.getRangeAt(0).cloneRange();
        let i = n.startContainer, s = n.endContainer;
        i && W(i) && n.setStartBefore(i), s && W(s) && n.setEndBefore(s);
      }
      return n && e.contains(n.commonAncestorContainer) ? this._lastSelection = n : (n = this._lastSelection, document.contains(n.commonAncestorContainer) || (n = null)), n || (n = Q(e.firstElementChild || e, 0)), n;
    }
    setSelection(t) {
      if (this._lastSelection = t, !this._isFocused)
        this._enableRestoreSelection();
      else {
        let e = window.getSelection();
        e && ("setBaseAndExtent" in Selection.prototype ? e.setBaseAndExtent(t.startContainer, t.startOffset, t.endContainer, t.endOffset) : (e.removeAllRanges(), e.addRange(t)));
      }
      return this;
    }
    _moveCursorTo(t) {
      let e = this._root, n = Q(e, t ? 0 : e.childNodes.length);
      return C(n), this.setSelection(n), this;
    }
    moveCursorToStart() {
      return this._moveCursorTo(true);
    }
    moveCursorToEnd() {
      return this._moveCursorTo(false);
    }
    getCursorPosition() {
      let t = this.getSelection(), e = t.getBoundingClientRect();
      if (e && !e.top) {
        this._ignoreChange = true;
        let n = h("SPAN");
        n.textContent = "​", X(t, n), e = n.getBoundingClientRect();
        let i = n.parentNode;
        i.removeChild(n), ne(i, t);
      }
      return e;
    }
    getPath() {
      return this._path;
    }
    _updatePathOnEvent() {
      if (this._isFocused) {
        let t = this._lastPathRange, e = this.getSelection();
        (!t || !t.commonAncestorContainer.isConnected || e.compareBoundaryPoints(0, t) !== 0 || e.compareBoundaryPoints(2, t) !== 0) && this._updatePath(e);
      }
    }
    _updatePath(t, e) {
      this._lastPathRange = t.cloneRange();
      let { startContainer: n, endContainer: i } = t, s;
      (e || n !== this._lastAnchorNode || i !== this._lastFocusNode) && (this._lastAnchorNode = n, this._lastFocusNode = i, s = n && i ? n === i ? this._getPath(i) : "(selection)" : "", (this._path !== s || n !== i) && (this._path = s, this.fireEvent("pathChange", { path: s }))), this.fireEvent(t.collapsed ? "cursor" : "select", { range: t });
    }
    _getPath(t) {
      let e = this._root, n = this._config, i = "";
      if (t && t !== e) {
        let s = t.parentNode;
        if (i = s ? this._getPath(s) : "", t instanceof HTMLElement) {
          let { id: r, classList: l } = t, a = Array.from(l).sort(), d = t.dir, c = n.classNames;
          i += (i ? ">" : "") + t.nodeName, r && (i += "#" + r), a.length && (i += ".", i += a.join(".")), d && (i += "[dir=" + d + "]"), l.contains(c.highlight) && (i += "[backgroundColor=" + t.style.backgroundColor.replace(/ /g, "") + "]"), l.contains(c.color) && (i += "[color=" + t.style.color.replace(/ /g, "") + "]"), l.contains(c.fontFamily) && (i += "[fontFamily=" + t.style.fontFamily.replace(/ /g, "") + "]"), l.contains(c.fontSize) && (i += "[fontSize=" + t.style.fontSize + "]");
        }
      }
      return i;
    }
    modifyDocument(t) {
      let e = this._mutation;
      return e && (e.takeRecords().length && this._docWasChanged(), e.disconnect()), this._ignoreAllChanges = true, t(), this._ignoreAllChanges = false, e && (e.observe(this._root, { childList: true, attributes: true, characterData: true, subtree: true }), this._ignoreChange = false), this;
    }
    _docWasChanged() {
      if (me(), this._mayHaveZWS = true, !this._ignoreAllChanges) {
        if (this._ignoreChange) {
          this._ignoreChange = false;
          return;
        }
        this._isInUndoState && (this._isInUndoState = false, this.fireEvent("undoStateChange", { canUndo: true, canRedo: false })), this.fireEvent("input");
      }
    }
    _recordUndoState(t, e) {
      let n = this._isInUndoState;
      if (!n || e) {
        let i = this._undoIndex + 1, s = this._undoStack, r = this._config.undo, { documentSizeThreshold: l, undoLimit: a } = r;
        if (i < this._undoStackLength && (s.length = this._undoStackLength = i), t && this._saveRangeToBookmark(t), n)
          return this;
        let d = this._getRawHTML();
        e && (i -= 1), l > -1 && d.length * 2 > l && a > -1 && i > a && (s.splice(0, i - a), i = a, this._undoStackLength = a), s[i] = d, this._undoIndex = i, this._undoStackLength += 1, this._isInUndoState = true;
      }
      return this;
    }
    saveUndoState(t) {
      let e = false;
      return t || (t = this.getSelection(), e = true), this._recordUndoState(t, this._isInUndoState), this._getRangeAndRemoveBookmark(t), e && this.setSelection(t), this;
    }
    undo() {
      if (this._undoIndex !== 0 || !this._isInUndoState) {
        this._recordUndoState(this.getSelection(), false), this._undoIndex -= 1, this._setRawHTML(this._undoStack[this._undoIndex]);
        let t = this._getRangeAndRemoveBookmark();
        t && this.setSelection(t), this._isInUndoState = true, this.fireEvent("undoStateChange", { canUndo: this._undoIndex !== 0, canRedo: true }), this.fireEvent("input");
      }
      return this.focus();
    }
    redo() {
      let t = this._undoIndex, e = this._undoStackLength;
      if (t + 1 < e && this._isInUndoState) {
        this._undoIndex += 1, this._setRawHTML(this._undoStack[this._undoIndex]);
        let n = this._getRangeAndRemoveBookmark();
        n && this.setSelection(n), this.fireEvent("undoStateChange", { canUndo: true, canRedo: t + 2 < e }), this.fireEvent("input");
      }
      return this.focus();
    }
    getRoot() {
      return this._root;
    }
    _getRawHTML() {
      return this._root.innerHTML;
    }
    _setRawHTML(t) {
      let e = this._root;
      e.innerHTML = t;
      let n = e, i = n.firstChild;
      if (!i || i.nodeName === "BR") {
        let s = this.createDefaultBlock();
        i ? n.replaceChild(s, i) : n.appendChild(s);
      } else
        for (;n = M(n, e); )
          x(n);
      return this._ignoreChange = true, this;
    }
    getHTML(t) {
      let e, n = "";
      return this.modifyDocument(() => {
        t && (e = this.getSelection(), this._saveRangeToBookmark(e));
        let i = this._root.querySelector(".squire-image-resize-container");
        i && i.remove(), n = this._getRawHTML().replace(/\u200B/g, ""), i && this._root.appendChild(i), t && this._getRangeAndRemoveBookmark(e);
      }), n;
    }
    setHTML(t) {
      let e = this._config.sanitizeToDOMFragment(t, this), n = this._root;
      Ee(e, this._config), ae(e, n, false), B(e, n);
      let i = e, s = i.firstChild;
      if (!s || s.nodeName === "BR") {
        let l = this.createDefaultBlock();
        s ? i.replaceChild(l, s) : i.appendChild(l);
      } else
        for (;i = M(i, n); )
          x(i);
      for (this._ignoreChange = true;s = n.lastChild; )
        n.removeChild(s);
      n.appendChild(e), this._undoIndex = -1, this._undoStack.length = 0, this._undoStackLength = 0, this._isInUndoState = false;
      let r = this._getRangeAndRemoveBookmark() || Q(n.firstElementChild || n, 0);
      return this.saveUndoState(r), this.setSelection(r), this._updatePath(r, true), this;
    }
    insertHTML(t, e) {
      let n = this._config, i = n.sanitizeToDOMFragment(t, this), s = this.getSelection();
      this.saveUndoState(s);
      try {
        let r = this._root;
        n.addLinks && this.addDetectedLinks(i, i), Ee(i, this._config), ae(i, r, false), Se(i), i.normalize();
        let l = i;
        for (;l = M(l, i); )
          x(l);
        let a = true;
        if (e) {
          let d = new CustomEvent("willPaste", { cancelable: true, detail: { html: t, fragment: i } });
          this.fireEvent("willPaste", d), i = d.detail.fragment, a = !d.defaultPrevented;
        }
        a && (Je(s, i, r), s.collapse(false), Ae(s, "A", r), this._ensureBottomLine()), this.setSelection(s), this._updatePath(s, true), e && this.focus();
      } catch (r) {
        this._config.didError(r);
      }
      return this;
    }
    insertElement(t, e) {
      if (e || (e = this.getSelection()), e.collapse(true), N(t))
        X(e, t), e.setStartAfter(t);
      else {
        let n = this._root, i = v(e, n), s = i || n, r = null;
        for (;s !== n && !s.nextSibling; )
          s = s.parentNode;
        if (s !== n) {
          let a = s.parentNode;
          r = I(a, s.nextSibling, n, n);
        }
        i && de(i) && E(i), n.insertBefore(t, r);
        let l = this.createDefaultBlock();
        n.insertBefore(l, r), e.setStart(l, 0), e.setEnd(l, 0), C(e);
      }
      return this.focus(), this.setSelection(e), this._updatePath(e), this;
    }
    insertImage(t, e) {
      let n = h("IMG", Object.assign({ src: t }, e));
      return this.insertElement(n), n;
    }
    insertPlainText(t, e) {
      let n = this.getSelection();
      if (n.collapsed && g(n.startContainer, this._root, "PRE")) {
        let c = true;
        if (e) {
          let u = new CustomEvent("willPaste", { cancelable: true, detail: { text: t } });
          this.fireEvent("willPaste", u), t = u.detail.text, c = !u.defaultPrevented;
        }
        if (c) {
          this.saveUndoState(n);
          let { startContainer: u, startOffset: f } = n, p;
          if (u instanceof Text)
            p = u;
          else {
            let m = f ? u.childNodes[f - 1] : null;
            if (m instanceof Text)
              p = m, f = p.length;
            else {
              let S = document.createTextNode("");
              u.insertBefore(S, u.childNodes[f]), p = S, f = 0;
            }
          }
          p.insertData(f, t), n.setStart(p, f + t.length), n.collapse(true);
        }
        return this.setSelection(n), this;
      }
      let i = t.split(`
`), s = this._config, { blockTag: r, blockAttributes: l } = s, a = "</" + r + ">", d = "<" + r;
      for (let c in l)
        d += " " + c + '="' + we(l[c]) + '"';
      d += ">";
      for (let c = 0, u = i.length;c < u; c += 1) {
        let f = i[c];
        f = we(f).replace(/ (?=(?: |$))/g, "&nbsp;"), c && (f = d + (f || "<BR>") + a), i[c] = f;
      }
      return this.insertHTML(i.join(""), e);
    }
    getSelectedText(t) {
      return Te(t || this.getSelection());
    }
    getFontInfo(t) {
      let e = { color: undefined, backgroundColor: undefined, fontFamily: undefined, fontSize: undefined };
      t || (t = this.getSelection()), C(t);
      let n = 0, i = t.commonAncestorContainer;
      if (t.collapsed || i instanceof Text)
        for (i instanceof Text && (i = i.parentNode);n < 4 && i; ) {
          let s = i.style;
          if (s) {
            let r = s.color;
            !e.color && r && (e.color = r, n += 1);
            let l = s.backgroundColor;
            !e.backgroundColor && l && (e.backgroundColor = l, n += 1);
            let a = s.fontFamily;
            !e.fontFamily && a && (e.fontFamily = a, n += 1);
            let d = s.fontSize;
            !e.fontSize && d && (e.fontSize = d, n += 1);
          }
          i = i.parentNode;
        }
      return e;
    }
    hasFormat(t, e, n) {
      t = t.toUpperCase(), e || (e = {}), n || (n = this.getSelection()), !n.collapsed && n.startContainer instanceof Text && n.startOffset === n.startContainer.length && n.startContainer.nextSibling && n.setStartBefore(n.startContainer.nextSibling), !n.collapsed && n.endContainer instanceof Text && n.endOffset === 0 && n.endContainer.previousSibling && n.setEndAfter(n.endContainer.previousSibling);
      let i = this._root, s = n.commonAncestorContainer;
      if (g(s, i, t, e))
        return true;
      if (s instanceof Text)
        return false;
      let r = new _(s, 4, (d) => z(n, d, true)), l = false, a;
      for (;a = r.nextNode(); ) {
        if (!g(a, i, t, e))
          return false;
        l = true;
      }
      return l;
    }
    changeFormat(t, e, n, i) {
      return n || (n = this.getSelection()), this.saveUndoState(n), e && (n = this._removeFormat(e.tag.toUpperCase(), e.attributes || {}, n, i)), t && (n = this._addFormat(t.tag.toUpperCase(), t.attributes || {}, n)), this.setSelection(n), this._updatePath(n, true), this.focus();
    }
    _addFormat(t, e, n) {
      let i = this._root;
      if (n.collapsed) {
        let s = x(h(t, e));
        X(n, s);
        let r = s.firstChild || s, l = r instanceof Text ? r.length : 0;
        n.setStart(r, l), n.collapse(true);
        let a = s;
        for (;N(a); )
          a = a.parentNode;
        le(a, s);
      } else {
        let s = new _(n.commonAncestorContainer, 5, (c) => (c instanceof Text || c.nodeName === "BR" || c.nodeName === "IMG") && z(n, c, true)), { startContainer: r, startOffset: l, endContainer: a, endOffset: d } = n;
        if (s.currentNode = r, !(r instanceof Element) && !(r instanceof Text) || !s.filter(r)) {
          let c = s.nextNode();
          if (!c)
            return n;
          r = c, l = 0;
        }
        do {
          let c = s.currentNode;
          if (!g(c, i, t, e)) {
            c === a && c.length > d && c.splitText(d), c === r && l && (c = c.splitText(l), a === r ? (a = c, d -= l) : a === r.parentNode && (d += 1), r = c, l = 0);
            let f = h(t, e);
            k(c, f), f.appendChild(c);
          }
        } while (s.nextNode());
        n = Q(r, l, a, d);
      }
      return n;
    }
    _removeFormat(t, e, n, i) {
      this._saveRangeToBookmark(n);
      let s;
      n.collapsed && (ie ? s = document.createTextNode("​") : s = document.createTextNode(""), X(n, s));
      let r = n.commonAncestorContainer;
      for (;N(r); )
        r = r.parentNode;
      let { startContainer: l, startOffset: a, endContainer: d, endOffset: c } = n, u = [], f = (m, S) => {
        if (z(n, m, false))
          return;
        let R, O;
        if (!z(n, m, true)) {
          !(m instanceof HTMLInputElement) && (!(m instanceof Text) || m.data) && u.push([S, m]);
          return;
        }
        if (m instanceof Text)
          m === d && c !== m.length && u.push([S, m.splitText(c)]), m === l && a && (m.splitText(a), u.push([S, m]));
        else
          for (R = m.firstChild;R; R = O)
            O = R.nextSibling, f(R, S);
      }, p = Array.from(r.getElementsByTagName(t)).filter((m) => z(n, m, true) && pe(m, t, e));
      if (i || p.forEach((m) => {
        f(m, m);
      }), u.forEach(([m, S]) => {
        m = m.cloneNode(false), k(S, m), m.appendChild(S);
      }), p.forEach((m) => {
        k(m, T(m));
      }), ie && s) {
        s = s.parentNode;
        let m = s;
        for (;m && N(m); )
          m = m.parentNode;
        m && le(m, s);
      }
      return this._getRangeAndRemoveBookmark(n), s && n.collapse(false), ne(r, n), n;
    }
    bold() {
      return this.changeFormat({ tag: "B" });
    }
    removeBold() {
      return this.changeFormat(null, { tag: "B" });
    }
    italic() {
      return this.changeFormat({ tag: "I" });
    }
    removeItalic() {
      return this.changeFormat(null, { tag: "I" });
    }
    underline() {
      return this.changeFormat({ tag: "U" });
    }
    removeUnderline() {
      return this.changeFormat(null, { tag: "U" });
    }
    strikethrough() {
      return this.changeFormat({ tag: "S" });
    }
    removeStrikethrough() {
      return this.changeFormat(null, { tag: "S" });
    }
    subscript() {
      return this.changeFormat({ tag: "SUB" }, { tag: "SUP" });
    }
    removeSubscript() {
      return this.changeFormat(null, { tag: "SUB" });
    }
    superscript() {
      return this.changeFormat({ tag: "SUP" }, { tag: "SUB" });
    }
    removeSuperscript() {
      return this.changeFormat(null, { tag: "SUP" });
    }
    makeLink(t, e) {
      let n = this.getSelection();
      if (n.collapsed) {
        let i = t.indexOf(":") + 1;
        if (i)
          for (;t[i] === "/"; )
            i += 1;
        X(n, document.createTextNode(t.slice(i)));
      }
      return e = Object.assign({ href: t }, this._config.tagAttributes.a, e), this.changeFormat({ tag: "A", attributes: e }, { tag: "A" }, n);
    }
    removeLink() {
      return this.changeFormat(null, { tag: "A" }, this.getSelection(), true);
    }
    addDetectedLinks(t, e) {
      let n = new _(t, 4, (l) => !g(l, e || this._root, "A")), i = this.linkRegExp, s = this._config.tagAttributes.a, r;
      for (;r = n.nextNode(); ) {
        let l = r.parentNode, a = r.data, d;
        for (;d = i.exec(a); ) {
          let c = d.index, u = c + d[0].length;
          c && l.insertBefore(document.createTextNode(a.slice(0, c)), r);
          let f = h("A", Object.assign({ href: d[1] ? /^(?:ht|f)tps?:/i.test(d[1]) ? d[1] : "http://" + d[1] : "mailto:" + d[0] }, s));
          f.textContent = a.slice(c, u), l.insertBefore(f, r), r.data = a = a.slice(u);
        }
      }
      return this;
    }
    setFontFace(t) {
      let e = this._config.classNames.fontFamily;
      return this.changeFormat(t ? { tag: "SPAN", attributes: { class: e, style: "font-family: " + t + ", sans-serif;" } } : null, { tag: "SPAN", attributes: { class: e } });
    }
    setFontSize(t) {
      let e = this._config.classNames.fontSize;
      return this.changeFormat(t ? { tag: "SPAN", attributes: { class: e, style: "font-size: " + (typeof t == "number" ? t + "px" : t) } } : null, { tag: "SPAN", attributes: { class: e } });
    }
    setTextColor(t) {
      let e = this._config.classNames.color;
      return this.changeFormat(t ? { tag: "SPAN", attributes: { class: e, style: "color:" + t } } : null, { tag: "SPAN", attributes: { class: e } });
    }
    setHighlightColor(t) {
      let e = this._config.classNames.highlight;
      return this.changeFormat(t ? { tag: "SPAN", attributes: { class: e, style: "background-color:" + t } } : null, { tag: "SPAN", attributes: { class: e } });
    }
    _ensureBottomLine() {
      let t = this._root, e = t;
      do
        e = e.lastElementChild;
      while (e && K(e));
      (!e || !F(e)) && t.appendChild(this.createDefaultBlock());
    }
    createDefaultBlock(t) {
      let e = this._config;
      return x(h(e.blockTag, e.blockAttributes, t));
    }
    splitBlock(t, e) {
      e || (e = this.getSelection());
      let n = this._root, i, s, r, l;
      if (this._recordUndoState(e), this._removeZWS(), this._getRangeAndRemoveBookmark(e), e.collapsed || P(e, n), this._config.addLinks) {
        C(e);
        let f = e.startContainer, p = e.startOffset;
        setTimeout(() => {
          Ce(this, f, p);
        }, 0);
      }
      if (i = v(e, n), i && (s = g(i, n, "PRE"))) {
        C(e), r = e.startContainer;
        let f = e.startOffset;
        return r instanceof Text || (r = document.createTextNode(""), s.insertBefore(r, s.firstChild), f = 0), !t && r instanceof Text && (r.data.charAt(f - 1) === `
` || j(e, n)) && (r.data.charAt(f) === `
` || G(e, n)) ? (r.deleteData(f && f - 1, f ? 2 : 1), l = I(r, f && f - 1, n, n), r = l.previousSibling, r.textContent || E(r), r = this.createDefaultBlock(), l.parentNode.insertBefore(r, l), l.textContent || E(l), e.setStart(r, 0)) : (r.insertData(f, `
`), r.nextSibling || s.appendChild(h("BR")), r.length === f + 1 ? e.setStartAfter(r) : e.setStart(r, f + 1)), e.collapse(true), this.setSelection(e), this._updatePath(e, true), this._docWasChanged(), this;
      }
      if (!i || t || /^T[HD]$/.test(i.nodeName))
        return Ae(e, "A", n), X(e, h("BR")), e.collapse(false), this.setSelection(e), this._updatePath(e, true), this;
      if ((s = g(i, n, "LI")) && (i = s), de(i)) {
        if (g(i, n, "UL") || g(i, n, "OL"))
          return this.decreaseListLevel(e), this;
        if (g(i, n, "BLOCKQUOTE"))
          return this.replaceWithBlankLine(e), this;
      }
      r = e.startContainer;
      let a = e.startOffset, d = this.tagAfterSplit[i.nodeName];
      l = I(r, a, i.parentNode, this._root);
      let c = this._config, u = null;
      for (d || (d = c.blockTag, u = c.blockAttributes), pe(l, d, u) || (i = h(d, u), l.dir && (i.dir = l.dir), k(l, i), i.appendChild(T(l)), l = i), le(i), Se(i), x(i);l instanceof Element; ) {
        let f = l.firstChild, p;
        if (l.nodeName === "A" && (!l.textContent || l.textContent === "​")) {
          f = document.createTextNode(""), k(l, f), l = f;
          break;
        }
        for (;f && f instanceof Text && !f.data && (p = f.nextSibling, !(!p || p.nodeName === "BR")); )
          E(f), f = p;
        if (!f || f.nodeName === "BR" || f instanceof Text)
          break;
        l = f;
      }
      return e = Q(l, 0), this.setSelection(e), this._updatePath(e, true), this;
    }
    forEachBlock(t, e, n) {
      n || (n = this.getSelection()), e && this.saveUndoState(n);
      let i = this._root, s = v(n, i), r = Z(n, i);
      if (s && r)
        do
          if (t(s) || s === r)
            break;
        while (s = M(s, i));
      return e && (this.setSelection(n), this._updatePath(n, true)), this;
    }
    modifyBlocks(t, e) {
      e || (e = this.getSelection()), this._recordUndoState(e, this._isInUndoState);
      let n = this._root;
      Ie(e, n), $(e, n, n, n);
      let i = Me(e, n, n);
      if (!e.collapsed) {
        let s = e.endContainer;
        if (s === n)
          e.collapse(false);
        else {
          for (;s.parentNode !== n; )
            s = s.parentNode;
          e.setStartBefore(s), e.collapse(true);
        }
      }
      return X(e, t.call(this, i)), e.endOffset < e.endContainer.childNodes.length && H(e.endContainer.childNodes[e.endOffset], n), H(e.startContainer.childNodes[e.startOffset], n), this._getRangeAndRemoveBookmark(e), this.setSelection(e), this._updatePath(e, true), this;
    }
    setTextAlignment(t) {
      return this.forEachBlock((e) => {
        let n = e.className.split(/\s+/).filter((i) => !!i && !/^align/.test(i)).join(" ");
        t ? (e.className = n + " align-" + t, e.style.textAlign = t) : (e.className = n, e.style.textAlign = "");
      }, true), this.focus();
    }
    setTextDirection(t) {
      return this.forEachBlock((e) => {
        t ? e.dir = t : e.removeAttribute("dir");
      }, true), this.focus();
    }
    _getListSelection(t, e) {
      let { commonAncestorContainer: n, startContainer: i, endContainer: s } = t;
      for (;n && n !== e && !/^[OU]L$/.test(n.nodeName); )
        n = n.parentNode;
      if (!n || n === e)
        return null;
      for (i === n && (i = i.childNodes[t.startOffset]), s === n && (s = s.childNodes[t.endOffset]);i && i.parentNode !== n; )
        i = i.parentNode;
      for (;s && s.parentNode !== n; )
        s = s.parentNode;
      return [n, i, s];
    }
    increaseListLevel(t) {
      t || (t = this.getSelection());
      let e = this._root, n = this._getListSelection(t, e);
      if (!n)
        return this.focus();
      let [i, s, r] = n;
      if (!s || s === i.firstChild)
        return this.focus();
      this._recordUndoState(t, this._isInUndoState);
      let l = i.nodeName, a = s.previousSibling, d, c;
      a.nodeName !== l && (d = this._config.tagAttributes[l.toLowerCase()], a = h(l, d), i.insertBefore(a, s));
      do
        c = s === r ? null : s.nextSibling, a.appendChild(s);
      while (s = c);
      return c = a.nextSibling, c && H(c, e), this._getRangeAndRemoveBookmark(t), this.setSelection(t), this._updatePath(t, true), this.focus();
    }
    decreaseListLevel(t) {
      t || (t = this.getSelection());
      let e = this._root, n = this._getListSelection(t, e);
      if (!n)
        return this.focus();
      let [i, s, r] = n;
      s || (s = i.firstChild), r || (r = i.lastChild), this._recordUndoState(t, this._isInUndoState);
      let l, a = null;
      if (s) {
        let d = i.parentNode;
        if (a = r.nextSibling ? I(i, r.nextSibling, d, e) : i.nextSibling, d !== e && d.nodeName === "LI") {
          for (d = d.parentNode;a; )
            l = a.nextSibling, r.appendChild(a), a = l;
          a = i.parentNode.nextSibling;
        }
        let c = !/^[OU]L$/.test(d.nodeName);
        do
          l = s === r ? null : s.nextSibling, i.removeChild(s), c && s.nodeName === "LI" && (s = this.createDefaultBlock([T(s)])), d.insertBefore(s, a);
        while (s = l);
      }
      return i.firstChild || E(i), a && H(a, e), this._getRangeAndRemoveBookmark(t), this.setSelection(t), this._updatePath(t, true), this.focus();
    }
    _makeList(t, e) {
      let n = ce(t, this._root), i = this._config.tagAttributes, s = i[e.toLowerCase()], r = i.li, l;
      for (;l = n.nextNode(); )
        if (l.parentNode instanceof HTMLLIElement && (l = l.parentNode, n.currentNode = l.lastChild), l instanceof HTMLLIElement) {
          l = l.parentNode;
          let a = l.nodeName;
          a !== e && /^[OU]L$/.test(a) && k(l, h(e, s, [T(l)]));
        } else {
          let a = h("LI", r);
          l.dir && (a.dir = l.dir);
          let d = l.previousSibling;
          d && d.nodeName === e ? (d.appendChild(a), E(l)) : k(l, h(e, s, [a])), a.appendChild(T(l)), n.currentNode = a;
        }
      return t;
    }
    makeUnorderedList() {
      return this.modifyBlocks((t) => this._makeList(t, "UL")), this.focus();
    }
    makeOrderedList() {
      return this.modifyBlocks((t) => this._makeList(t, "OL")), this.focus();
    }
    removeList() {
      return this.modifyBlocks((t) => {
        let e = t.querySelectorAll("UL, OL"), n = t.querySelectorAll("LI"), i = this._root;
        for (let s = 0, r = e.length;s < r; s += 1) {
          let l = e[s], a = T(l);
          B(a, i), k(l, a);
        }
        for (let s = 0, r = n.length;s < r; s += 1) {
          let l = n[s];
          F(l) ? k(l, this.createDefaultBlock([T(l)])) : (B(l, i), k(l, T(l)));
        }
        return t;
      }), this.focus();
    }
    increaseQuoteLevel(t) {
      return this.modifyBlocks((e) => h("BLOCKQUOTE", this._config.tagAttributes.blockquote, [e]), t), this.focus();
    }
    decreaseQuoteLevel(t) {
      return this.modifyBlocks((e) => (Array.from(e.querySelectorAll("blockquote")).filter((n) => !g(n.parentNode, e, "BLOCKQUOTE")).forEach((n) => {
        k(n, T(n));
      }), e), t), this.focus();
    }
    removeQuote(t) {
      return this.modifyBlocks((e) => (Array.from(e.querySelectorAll("blockquote")).forEach((n) => {
        k(n, T(n));
      }), e), t), this.focus();
    }
    replaceWithBlankLine(t) {
      return this.modifyBlocks(() => this.createDefaultBlock([h("INPUT", { id: this.startSelectionId, type: "hidden" }), h("INPUT", { id: this.endSelectionId, type: "hidden" })]), t), this.focus();
    }
    code() {
      let t = this.getSelection();
      return t.collapsed || K(t.commonAncestorContainer) ? (this.modifyBlocks((e) => {
        let n = this._root, i = document.createDocumentFragment(), s = ce(e, n), r;
        for (;r = s.nextNode(); ) {
          let a = r.querySelectorAll("BR"), d = [], c = a.length;
          for (let u = 0;u < c; u += 1)
            d[u] = te(a[u], false);
          for (;c--; ) {
            let u = a[c];
            d[c] ? k(u, document.createTextNode(`
`)) : E(u);
          }
          for (a = r.querySelectorAll("CODE"), c = a.length;c--; )
            k(a[c], T(a[c]));
          i.childNodes.length && i.appendChild(document.createTextNode(`
`)), i.appendChild(T(r));
        }
        let l = new _(i, 4);
        for (;r = l.nextNode(); )
          r.data = r.data.replace(/ /g, " ");
        return i.normalize(), x(h("PRE", this._config.tagAttributes.pre, [i]));
      }, t), this.focus()) : this.changeFormat({ tag: "CODE", attributes: this._config.tagAttributes.code }, null, t), this;
    }
    removeCode() {
      let t = this.getSelection(), e = t.commonAncestorContainer;
      return g(e, this._root, "PRE") ? (this.modifyBlocks((i) => {
        let s = this._root, r = i.querySelectorAll("PRE"), l = r.length;
        for (;l--; ) {
          let a = r[l], d = new _(a, 4), c;
          for (;c = d.nextNode(); ) {
            let u = c.data;
            u = u.replace(/ (?= )/g, " ");
            let f = document.createDocumentFragment(), p;
            for (;(p = u.indexOf(`
`)) > -1; )
              f.appendChild(document.createTextNode(u.slice(0, p))), f.appendChild(h("BR")), u = u.slice(p + 1);
            c.parentNode.insertBefore(f, c), c.data = u;
          }
          B(a, s), k(a, T(a));
        }
        return i;
      }, t), this.focus()) : this.changeFormat(null, { tag: "CODE" }, t), this;
    }
    toggleCode() {
      return this.hasFormat("PRE") || this.hasFormat("CODE") ? this.removeCode() : this.code(), this;
    }
    _removeFormatting(t, e) {
      for (let n = t.firstChild, i;n; n = i) {
        if (i = n.nextSibling, N(n)) {
          if (n instanceof Text || n.nodeName === "BR" || n.nodeName === "IMG") {
            e.appendChild(n);
            continue;
          }
        } else if (F(n)) {
          e.appendChild(this.createDefaultBlock([this._removeFormatting(n, document.createDocumentFragment())]));
          continue;
        }
        this._removeFormatting(n, e);
      }
      return e;
    }
    removeAllFormatting(t) {
      if (t || (t = this.getSelection()), t.collapsed)
        return this.focus();
      let e = this._root, n = t.commonAncestorContainer;
      for (;n && !F(n); )
        n = n.parentNode;
      if (n || (Ie(t, e), n = e), n instanceof Text)
        return this.focus();
      this.saveUndoState(t), $(t, n, n, e);
      let i = t.startContainer, s = t.startOffset, r = t.endContainer, l = t.endOffset, a = document.createDocumentFragment(), d = document.createDocumentFragment(), c = I(r, l, n, e), u = I(i, s, n, e), f;
      for (;u !== c; )
        f = u.nextSibling, a.appendChild(u), u = f;
      if (this._removeFormatting(a, d), d.normalize(), u = d.firstChild, f = d.lastChild, u) {
        n.insertBefore(d, c);
        let p = Array.from(n.childNodes);
        s = p.indexOf(u), l = f ? p.indexOf(f) + 1 : 0;
      } else
        c && (s = Array.from(n.childNodes).indexOf(c), l = s);
      return t.setStart(n, s), t.setEnd(n, l), ne(n, t), C(t), this.setSelection(t), this._updatePath(t, true), this.focus();
    }
  };
  var ni = xe;

  // src/helpers.js
  var TOOLBAR_SEPARATOR = "|";
  var TOOLBAR_END_SEPARATOR = "||";
  var DEFAULT_TOOLBAR = [
    "bold",
    "italic",
    TOOLBAR_SEPARATOR,
    "bullet-list",
    "ordered-list",
    TOOLBAR_SEPARATOR,
    "link",
    "blockquote",
    TOOLBAR_SEPARATOR,
    "undo",
    "redo"
  ];
  var TOOLBAR_COMMANDS = new Set([
    ...DEFAULT_TOOLBAR.filter((entry) => entry !== TOOLBAR_SEPARATOR && entry !== TOOLBAR_END_SEPARATOR),
    "ai"
  ]);
  function normalizeToolbar(value) {
    if (value == null)
      return [...DEFAULT_TOOLBAR];
    const entries = Array.isArray(value) ? value : String(value).match(/\|\||\||[^\s,|]+/g) ?? [];
    if (entries.length === 1 && entries[0] === "none")
      return [];
    const result = [];
    let hasEndSeparator = false;
    for (const entry of entries) {
      if (entry === TOOLBAR_END_SEPARATOR) {
        while (result.at(-1) === TOOLBAR_SEPARATOR)
          result.pop();
        if (!hasEndSeparator) {
          result.push(entry);
          hasEndSeparator = true;
        }
        continue;
      }
      if (entry === TOOLBAR_SEPARATOR) {
        if (result.length && result.at(-1) !== TOOLBAR_SEPARATOR && result.at(-1) !== TOOLBAR_END_SEPARATOR) {
          result.push(entry);
        }
        continue;
      }
      if (!entry || !TOOLBAR_COMMANDS.has(entry) || result.includes(entry))
        continue;
      result.push(entry);
    }
    while (result.at(-1) === TOOLBAR_SEPARATOR || result.at(-1) === TOOLBAR_END_SEPARATOR)
      result.pop();
    return result;
  }
  function toolbarSections(toolbar) {
    const start = [[]];
    const end = [[]];
    let section = start;
    for (const entry of toolbar) {
      if (entry === TOOLBAR_END_SEPARATOR) {
        section = end;
      } else if (entry === TOOLBAR_SEPARATOR) {
        section.push([]);
      } else {
        section.at(-1)?.push(entry);
      }
    }
    return {
      start: start.filter((group) => group.length),
      end: end.filter((group) => group.length)
    };
  }
  function matchSuggestionText(textBeforeCaret, triggers) {
    let best = null;
    for (const trigger of triggers) {
      if (!trigger)
        continue;
      const start = textBeforeCaret.lastIndexOf(trigger);
      if (start < 0)
        continue;
      const before = start === 0 ? "" : textBeforeCaret[start - 1];
      if (before && !/[\s([{]/.test(before))
        continue;
      const query = textBeforeCaret.slice(start + trigger.length);
      if (/\s/.test(query))
        continue;
      if (!best || start > best.start || start === best.start && trigger.length > best.trigger.length) {
        best = { trigger, query, start };
      }
    }
    return best;
  }
  function isSafeHref(href) {
    const value = String(href ?? "").trim();
    if (!value || /^[\\/]{2}/.test(value))
      return false;
    if (value.startsWith("#") || value.startsWith("/") || value.startsWith("./") || value.startsWith("../")) {
      return true;
    }
    try {
      const url = new URL(value, "https://example.invalid/");
      return ["http:", "https:", "mailto:", "tel:"].includes(url.protocol);
    } catch {
      return false;
    }
  }
  var LINK_REL_TOKENS = ["noopener", "noreferrer", "nofollow", "ugc", "sponsored"];
  function normalizeLinkTarget(target) {
    return target === "_blank" ? "_blank" : "";
  }
  function normalizeLinkRel(rel, target) {
    const tokens = new Set(String(rel ?? "").toLowerCase().split(/\s+/).filter((token) => LINK_REL_TOKENS.includes(token)));
    if (target === "_blank")
      tokens.add("noopener");
    return LINK_REL_TOKENS.filter((token) => tokens.has(token)).join(" ");
  }
  function isEditorEmpty(root) {
    if (root.querySelector("[data-rt-mention]"))
      return false;
    return !(root.textContent ?? "").replace(/[\s\u00a0\u200b]+/g, "").length;
  }
  function mentionFromElement(element) {
    if (!(element instanceof HTMLElement) || !element.hasAttribute("data-rt-mention"))
      return null;
    const type = element.getAttribute("data-rt-mention") || "mention";
    const id = element.getAttribute("data-id") || "";
    return { type, id, label: element.textContent ?? "" };
  }

  // src/icons.js
  var SVG_NS = "http://www.w3.org/2000/svg";
  var ICON_PATHS = {
    bold: ["M7 5h6a3.5 3.5 0 0 1 0 7h-6l0 -7", "M13 12h1a3.5 3.5 0 0 1 0 7h-7v-7"],
    italic: ["M11 5l6 0", "M7 19l6 0", "M14 5l-4 14"],
    list: ["M9 6l11 0", "M9 12l11 0", "M9 18l11 0", "M5 6l0 .01", "M5 12l0 .01", "M5 18l0 .01"],
    "list-numbers": [
      "M11 6h9",
      "M11 12h9",
      "M12 18h8",
      "M4 16a2 2 0 1 1 4 0c0 .591 -.5 1 -1 1.5l-3 2.5h4",
      "M6 10v-6l-2 2"
    ],
    link: [
      "M9 15l6 -6",
      "M11 6l.463 -.536a5 5 0 0 1 7.071 7.072l-.534 .464",
      "M13 18l-.397 .534a5.068 5.068 0 0 1 -7.127 0a4.972 4.972 0 0 1 0 -7.071l.524 -.463"
    ],
    quote: [
      "M10 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5",
      "M19 11h-4a1 1 0 0 1 -1 -1v-3a1 1 0 0 1 1 -1h3a1 1 0 0 1 1 1v6c0 2.667 -1.333 4.333 -4 5"
    ],
    "arrow-back-up": ["M9 14l-4 -4l4 -4", "M5 10h11a4 4 0 1 1 0 8h-1"],
    "arrow-forward-up": ["M15 14l4 -4l-4 -4", "M19 10h-11a4 4 0 1 0 0 8h1"],
    sparkles: [
      "M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2m-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6"
    ]
  };
  function createToolbarIcon(doc, name) {
    const paths = ICON_PATHS[name];
    if (!paths)
      throw new Error(`Unknown toolbar icon: ${name}`);
    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("class", "rt-icon");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "none");
    svg.setAttribute("stroke", "currentColor");
    svg.setAttribute("stroke-width", "2");
    svg.setAttribute("stroke-linecap", "round");
    svg.setAttribute("stroke-linejoin", "round");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    for (const d of paths) {
      const path = doc.createElementNS(SVG_NS, "path");
      path.setAttribute("d", d);
      svg.append(path);
    }
    return svg;
  }

  // src/link-edit.js
  function editedLinkForRange(range) {
    const node = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const link = node?.closest("a") ?? null;
    if (!link)
      return null;
    if (range.collapsed || link.contains(range.startContainer) && link.contains(range.endContainer))
      return link;
    return null;
  }
  function selectionIncludesMention(range) {
    return Boolean(range.cloneContents().querySelector("[data-rt-mention]"));
  }
  function linkTargetFingerprint(range, link) {
    const doc = range.startContainer.ownerDocument ?? document;
    const contents = doc.createElement("div");
    contents.append(range.cloneContents());
    const target = link ? link.outerHTML : contents.innerHTML;
    return [target, range.startContainer.textContent, range.endContainer.textContent].join("\x00");
  }
  function applyLinkEdit(editor, result, range, root, link) {
    const doc = root.ownerDocument;
    if (link) {
      editor.saveUndoState(range);
      applyLinkAttributes(link, result.href, result.target, true);
      if (result.text != null) {
        link.textContent = result.text;
        if (link.parentNode) {
          const after = doc.createRange();
          after.setStartAfter(link);
          after.collapse(true);
          editor.setSelection(after);
        }
      }
      return;
    }
    const anchor = doc.createElement("a");
    applyLinkAttributes(anchor, result.href, result.target, false);
    if (range.collapsed) {
      anchor.textContent = result.text ?? result.href;
      editor.saveUndoState(range);
      editor.insertElement(anchor);
      return;
    }
    if (result.text != null) {
      anchor.textContent = result.text;
      editor.insertHTML(anchor.outerHTML);
      return;
    }
    const { href: _href, ...attributes } = attributeMap(anchor);
    editor.makeLink(result.href, attributes);
  }
  function applyLinkAttributes(link, href, target, preserveTarget) {
    link.setAttribute("href", href);
    const current = normalizeLinkTarget(link.getAttribute("target"));
    const next = target === undefined ? preserveTarget ? current : "" : normalizeLinkTarget(target);
    if (next)
      link.setAttribute("target", next);
    else
      link.removeAttribute("target");
    const rel = normalizeLinkRel(link.getAttribute("rel"), next);
    if (rel)
      link.setAttribute("rel", rel);
    else
      link.removeAttribute("rel");
  }
  function attributeMap(link) {
    return Object.fromEntries([...link.attributes].map((attribute) => [attribute.name, attribute.value]));
  }

  // src/link-panel.js
  init_panel();
  var DEFAULT_LABELS = {
    title: "Link",
    url: "URL",
    text: "Text",
    newTab: "Open in new tab",
    remove: "Remove",
    cancel: "Cancel",
    apply: "Apply"
  };

  class LinkPanel {
    constructor(parent, { labels = {}, renderPicker = null, reportError = () => {
      return;
    } } = {}) {
      const doc = parent.ownerDocument;
      const text = { ...DEFAULT_LABELS };
      for (const key of Object.keys(DEFAULT_LABELS)) {
        const value = labels[key];
        if (typeof value === "string")
          text[key] = value;
      }
      this.panel = new AnchoredPanel({
        document: doc,
        parent,
        className: "rt-panel rt-link-panel",
        label: text.title,
        containsAdditional: (target) => this._pickerContains?.(target) ?? false,
        onClose: (reason) => {
          const requestId = this._requestId;
          this._closePicker();
          if (reason !== "submit")
            this._settle(null, requestId);
        }
      });
      const title = doc.createElement("div");
      title.className = "rt-panel-title";
      title.textContent = text.title;
      this.form = doc.createElement("div");
      this.form.className = "rt-panel-form";
      const urlField = doc.createElement("label");
      urlField.className = "rt-panel-field";
      const urlLabel = doc.createElement("span");
      urlLabel.className = "rt-panel-label";
      urlLabel.textContent = text.url;
      this.input = doc.createElement("input");
      this.input.className = "rt-panel-input";
      this.input.type = "text";
      this.input.inputMode = "url";
      this.input.autocomplete = "off";
      this.input.spellcheck = false;
      this.input.placeholder = "https://";
      this.input.dataset.panelInitialFocus = "";
      urlField.append(urlLabel, this.input);
      this.pickerContainer = doc.createElement("div");
      this.pickerContainer.className = "rt-panel-picker";
      this.pickerContainer.hidden = true;
      const textField = doc.createElement("label");
      textField.className = "rt-panel-field";
      const textLabel = doc.createElement("span");
      textLabel.className = "rt-panel-label";
      textLabel.textContent = text.text;
      this.textInput = doc.createElement("input");
      this.textInput.className = "rt-panel-input";
      this.textInput.type = "text";
      this.textInput.autocomplete = "off";
      textField.append(textLabel, this.textInput);
      const targetField = doc.createElement("label");
      targetField.className = "rt-panel-check";
      this.targetInput = doc.createElement("input");
      this.targetInput.type = "checkbox";
      const targetLabel = doc.createElement("span");
      targetLabel.textContent = text.newTab;
      targetField.append(this.targetInput, targetLabel);
      const actions = doc.createElement("div");
      actions.className = "rt-panel-actions";
      this.removeButton = doc.createElement("button");
      this.removeButton.type = "button";
      this.removeButton.textContent = text.remove;
      const cancel = doc.createElement("button");
      cancel.type = "button";
      cancel.textContent = text.cancel;
      const apply = doc.createElement("button");
      apply.type = "button";
      apply.className = "rt-panel-primary";
      apply.textContent = text.apply;
      actions.append(this.removeButton, cancel, apply);
      this.form.append(urlField, this.pickerContainer, textField, targetField, actions);
      this.panel.element.append(title, this.form);
      this._resolve = null;
      this._nextRequestId = 0;
      this._requestId = 0;
      this._initialText = "";
      this._pickerText = null;
      this._renderPicker = renderPicker;
      this._reportError = reportError;
      this._pickerController = null;
      this._pickerCleanup = null;
      this._pickerContains = null;
      apply.addEventListener("click", () => this._apply());
      for (const input of [this.input, this.textInput]) {
        input.addEventListener("keydown", (event) => {
          if (event.key !== "Enter" || event.isComposing)
            return;
          event.preventDefault();
          this._apply();
        });
      }
      this.removeButton.addEventListener("click", () => this._submit({ href: "" }));
      cancel.addEventListener("click", () => this.panel.close("cancel", true));
    }
    get isOpen() {
      return this.panel.isOpen;
    }
    request(anchor, { href, text, target, canRemove }) {
      this.panel.close("reopen", false);
      this._settle(null);
      this._closePicker();
      this.input.value = href;
      this.textInput.value = text;
      this._initialText = this.textInput.value;
      this._pickerText = null;
      this.targetInput.checked = target === "_blank";
      this.removeButton.hidden = !canRemove;
      const requestId = ++this._nextRequestId;
      this._requestId = requestId;
      const answer = new Promise((resolve) => {
        this._resolve = resolve;
      });
      if (this._renderPicker)
        this._openPicker(href, text);
      this.panel.open(anchor);
      this.input.select();
      return answer;
    }
    cancel() {
      const requestId = this._requestId;
      this.panel.close("cancel", false);
      this._settle(null, requestId);
    }
    destroy() {
      this._settle(null);
      this.panel.destroy();
    }
    _openPicker(href, text) {
      this._pickerController = new AbortController;
      const signal = this._pickerController.signal;
      this.pickerContainer.hidden = false;
      try {
        const handle = this._renderPicker?.({
          container: this.pickerContainer,
          href,
          text,
          signal,
          select: (selection) => {
            if (!signal.aborted)
              this._selectPickerValue(selection);
          }
        });
        this._pickerCleanup = handle?.cleanup ?? null;
        this._pickerContains = handle?.contains ?? null;
      } catch (error) {
        this._closePicker();
        throw error;
      }
    }
    _selectPickerValue(selection) {
      if (!selection || typeof selection.href !== "string") {
        throw new TypeError("A link picker selection requires a string href.");
      }
      this.input.value = selection.href;
      if (selection.text == null)
        return;
      if (typeof selection.text !== "string")
        throw new TypeError("A link picker selection text must be a string.");
      if (this.textInput.value !== "" && this.textInput.value !== this._pickerText)
        return;
      this.textInput.value = selection.text;
      this._pickerText = selection.text;
    }
    _closePicker() {
      const controller = this._pickerController;
      if (!controller)
        return;
      const cleanup = this._pickerCleanup;
      this._pickerCleanup = null;
      this._pickerContains = null;
      this._pickerController = null;
      this.pickerContainer.replaceChildren();
      this.pickerContainer.hidden = true;
      controller.abort();
      try {
        cleanup?.();
      } catch (error) {
        this._reportError(error);
      }
    }
    _apply() {
      const result = {
        href: this.input.value,
        target: this.targetInput.checked ? "_blank" : "_self"
      };
      if (this.textInput.value !== this._initialText)
        result.text = this.textInput.value;
      this._submit(result);
    }
    _submit(value) {
      const requestId = this._requestId;
      this.panel.close("submit", false);
      this._settle(value, requestId);
    }
    _settle(value, requestId = this._requestId) {
      if (requestId !== this._requestId)
        return;
      const resolve = this._resolve;
      this._resolve = null;
      this._requestId = 0;
      resolve?.(value);
    }
  }

  // node_modules/dompurify/dist/purify.es.mjs
  /*! @license DOMPurify 3.5.2 | (c) Cure53 and other contributors | Released under the Apache license 2.0 and Mozilla Public License 2.0 | github.com/cure53/DOMPurify/blob/3.5.2/LICENSE */
  function _OverloadYield(e, d) {
    this.v = e, this.k = d;
  }
  function _arrayLikeToArray(r, a) {
    (a == null || a > r.length) && (a = r.length);
    for (var e = 0, n = Array(a);e < a; e++)
      n[e] = r[e];
    return n;
  }
  function _iterableToArrayLimit(r, l) {
    var t = r == null ? null : typeof Symbol != "undefined" && r[Symbol.iterator] || r["@@iterator"];
    if (Array.isArray(r) && (t == null || t === (typeof Symbol != "undefined" && [][Symbol.iterator]) || t === []["@@iterator"]))
      return r;
    if (t != null) {
      var e, n, i, a, o = [], u = true, f = false;
      try {
        if (i = (t = t.call(r)).next, l === 0) {
          if (Object(t) !== t)
            return;
          u = false;
        } else
          for (;!(u = (e = i.call(t)).done) && (o.push(e.value), o.length !== l); u = true)
            ;
      } catch (r) {
        f = true, n = r;
      } finally {
        try {
          if (!u && (a = t.return) != null && (a = a.call(t), Object(a) !== a))
            return;
        } finally {
          if (f)
            throw n;
        }
      }
      return o;
    }
  }
  function _nonIterableRest() {
    throw new TypeError(`Invalid attempt to destructure non-iterable instance.
In order to be iterable, non-array objects must have a [Symbol.iterator]() method.`);
  }
  /*! regenerator-runtime -- Copyright (c) 2014-present, Facebook, Inc. -- license (MIT): https://github.com/babel/babel/blob/main/packages/babel-helpers/LICENSE */
  function _slicedToArray(r, e) {
    return _iterableToArrayLimit(r, e) || _unsupportedIterableToArray(r, e) || _nonIterableRest();
  }
  function _unsupportedIterableToArray(r, a) {
    if (r) {
      if (typeof r == "string")
        return _arrayLikeToArray(r, a);
      var t = {}.toString.call(r).slice(8, -1);
      return t === "Object" && r.constructor && (t = r.constructor.name), t === "Map" || t === "Set" ? Array.from(r) : t === "Arguments" || /^(?:Ui|I)nt(?:8|16|32)(?:Clamped)?Array$/.test(t) ? _arrayLikeToArray(r, a) : undefined;
    }
  }
  function AsyncGenerator(e) {
    var t, n;
    function resume(t, n) {
      try {
        var r = e[t](n), o = r.value, u = o instanceof _OverloadYield;
        Promise.resolve(u ? o.v : o).then(function(n) {
          if (u) {
            var i = t === "return" && o.k ? t : "next";
            if (!o.k || n.done)
              return resume(i, n);
            n = e[i](n).value;
          }
          settle(!!r.done, n);
        }, function(e) {
          resume("throw", e);
        });
      } catch (e) {
        settle(2, e);
      }
    }
    function settle(e, r) {
      e === 2 ? t.reject(r) : t.resolve({
        value: r,
        done: e
      }), (t = t.next) ? resume(t.key, t.arg) : n = null;
    }
    this._invoke = function(e, r) {
      return new Promise(function(o, u) {
        var i = {
          key: e,
          arg: r,
          resolve: o,
          reject: u,
          next: null
        };
        n ? n = n.next = i : (t = n = i, resume(e, r));
      });
    }, typeof e.return != "function" && (this.return = undefined);
  }
  AsyncGenerator.prototype[typeof Symbol == "function" && Symbol.asyncIterator || "@@asyncIterator"] = function() {
    return this;
  }, AsyncGenerator.prototype.next = function(e) {
    return this._invoke("next", e);
  }, AsyncGenerator.prototype.throw = function(e) {
    return this._invoke("throw", e);
  }, AsyncGenerator.prototype.return = function(e) {
    return this._invoke("return", e);
  };
  var entries = Object.entries;
  var objectKeys = Object.keys;
  var setPrototypeOf = Object.setPrototypeOf;
  var getPrototypeOf = Object.getPrototypeOf;
  var getOwnPropertyDescriptor = Object.getOwnPropertyDescriptor;
  var freeze = Object.freeze;
  var seal = Object.seal;
  var create = Object.create;
  var apply = Reflect.apply;
  var construct = Reflect.construct;
  var NODE_TYPE = {
    element: 1,
    text: 3,
    processingInstruction: 7,
    comment: 8,
    document: 9,
    documentFragment: 11
  };
  var arrayForEach = unapply(Array.prototype.forEach);
  var arrayLastIndexOf = unapply(Array.prototype.lastIndexOf);
  var arrayPop = unapply(Array.prototype.pop);
  var arrayPush = unapply(Array.prototype.push);
  var arraySlice = unapply(Array.prototype.slice);
  var arraySplice = unapply(Array.prototype.splice);
  var arrayIsArray = Array.isArray;
  var setCreate = unconstruct(Set);
  var setAdd = unapply(Set.prototype.add);
  var setHas = unapply(Set.prototype.has);
  var setDelete = unapply(Set.prototype.delete);
  var mapCreate = unconstruct(Map);
  var mapGet = unapply(Map.prototype.get);
  var mapSet = unapply(Map.prototype.set);
  var stringToLowerCase = unapply(String.prototype.toLowerCase);
  var stringToString = unapply(String.prototype.toString);
  var stringMatch = unapply(String.prototype.match);
  var stringReplace = unapply(String.prototype.replace);
  var stringIndexOf = unapply(String.prototype.indexOf);
  var stringTrim = unapply(String.prototype.trim);
  var numberToString = unapply(Number.prototype.toString);
  var booleanToString = unapply(Boolean.prototype.toString);
  var bigintToString = typeof BigInt === "undefined" ? null : unapply(BigInt.prototype.toString);
  var symbolToString = typeof Symbol === "undefined" ? null : unapply(Symbol.prototype.toString);
  var objectHasOwnProperty = unapply(Object.prototype.hasOwnProperty);
  var objectToString = unapply(Object.prototype.toString);
  var regExpTestRaw = RegExp.prototype.test;
  var regExpTest = function regExpTest(regExp, value) {
    if (regExp instanceof RegExp)
      regExp.lastIndex = 0;
    return apply(regExpTestRaw, regExp, [value]);
  };
  var typeErrorCreate = unconstruct(TypeError);
  function unapply(func) {
    return function(thisArg) {
      for (var _len = arguments.length, args = new Array(_len > 1 ? _len - 1 : 0), _key = 1;_key < _len; _key++)
        args[_key - 1] = arguments[_key];
      return apply(func, thisArg, args);
    };
  }
  function unconstruct(Func) {
    return function() {
      for (var _len2 = arguments.length, args = new Array(_len2), _key2 = 0;_key2 < _len2; _key2++)
        args[_key2] = arguments[_key2];
      return construct(Func, args);
    };
  }
  function addToSet(set, array) {
    let transformCaseFunc = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : stringToLowerCase;
    setPrototypeOf(set, null);
    if (!arrayIsArray(array))
      return set;
    let l = array.length;
    while (l--) {
      const element = array[l];
      set[typeof element === "string" ? transformCaseFunc(element) : element] = true;
    }
    return set;
  }
  function cleanArray(array) {
    const copy = [];
    for (let index = 0;index < array.length; index++)
      copy[index] = objectHasOwnProperty(array, index) ? array[index] : null;
    return copy;
  }
  function clone(object) {
    const newObject = create(null);
    for (const _ref of entries(object)) {
      var _ref2 = _slicedToArray(_ref, 2);
      const property = _ref2[0];
      const value = _ref2[1];
      if (arrayIsArray(value))
        newObject[property] = cleanArray(value);
      else if (value && typeof value === "object" && value.constructor === Object)
        newObject[property] = clone(value);
      else
        newObject[property] = value;
    }
    return newObject;
  }
  function cloneSet(set) {
    const newSet = create(null);
    const keys = objectKeys(set);
    let l = keys.length;
    while (l--)
      newSet[keys[l]] = set[keys[l]];
    return newSet;
  }
  function stringifyValue(value) {
    switch (typeof value) {
      case "string":
        return value;
      case "number":
        return numberToString(value);
      case "boolean":
        return booleanToString(value);
      case "bigint":
        return bigintToString ? bigintToString(value) : "0";
      case "symbol":
        return symbolToString ? symbolToString(value) : "Symbol()";
      case "undefined":
        return objectToString(value);
      case "function":
      case "object": {
        if (value === null)
          return objectToString(value);
        const valueAsRecord = value;
        const valueToString = lookupGetter(valueAsRecord, "toString");
        if (typeof valueToString === "function") {
          const stringified = valueToString(valueAsRecord);
          return typeof stringified === "string" ? stringified : objectToString(stringified);
        }
        return objectToString(value);
      }
      default:
        return objectToString(value);
    }
  }
  function lookupGetter(object, prop) {
    while (object !== null) {
      const desc = getOwnPropertyDescriptor(object, prop);
      if (desc) {
        if (desc.get)
          return unapply(desc.get);
        if (typeof desc.value === "function")
          return unapply(desc.value);
      }
      object = getPrototypeOf(object);
    }
    function fallbackValue() {
      return null;
    }
    return fallbackValue;
  }
  function lookupAccessor(object, prop) {
    while (object !== null) {
      const desc = getOwnPropertyDescriptor(object, prop);
      if (desc)
        return desc.get ? unapply(desc.get) : null;
      object = getPrototypeOf(object);
    }
    return null;
  }
  function isRegex(value) {
    if (!value)
      return false;
    try {
      regExpTest(value, "");
      return true;
    } catch (_unused) {
      return false;
    }
  }
  var html$1 = freeze([
    "a",
    "abbr",
    "acronym",
    "address",
    "area",
    "article",
    "aside",
    "audio",
    "b",
    "bdi",
    "bdo",
    "big",
    "blink",
    "blockquote",
    "body",
    "br",
    "button",
    "canvas",
    "caption",
    "center",
    "cite",
    "code",
    "col",
    "colgroup",
    "content",
    "data",
    "datalist",
    "dd",
    "decorator",
    "del",
    "details",
    "dfn",
    "dialog",
    "dir",
    "div",
    "dl",
    "dt",
    "element",
    "em",
    "fieldset",
    "figcaption",
    "figure",
    "font",
    "footer",
    "form",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "head",
    "header",
    "hgroup",
    "hr",
    "html",
    "i",
    "img",
    "input",
    "ins",
    "kbd",
    "label",
    "legend",
    "li",
    "main",
    "map",
    "mark",
    "marquee",
    "menu",
    "menuitem",
    "meter",
    "nav",
    "nobr",
    "ol",
    "optgroup",
    "option",
    "output",
    "p",
    "picture",
    "pre",
    "progress",
    "q",
    "rp",
    "rt",
    "ruby",
    "s",
    "samp",
    "search",
    "section",
    "select",
    "shadow",
    "slot",
    "small",
    "source",
    "spacer",
    "span",
    "strike",
    "strong",
    "style",
    "sub",
    "summary",
    "sup",
    "table",
    "tbody",
    "td",
    "template",
    "textarea",
    "tfoot",
    "th",
    "thead",
    "time",
    "tr",
    "track",
    "tt",
    "u",
    "ul",
    "var",
    "video",
    "wbr"
  ]);
  var svg$1 = freeze([
    "svg",
    "a",
    "altglyph",
    "altglyphdef",
    "altglyphitem",
    "animatecolor",
    "animatemotion",
    "animatetransform",
    "circle",
    "clippath",
    "defs",
    "desc",
    "ellipse",
    "filter",
    "font",
    "g",
    "glyph",
    "glyphref",
    "hkern",
    "image",
    "line",
    "lineargradient",
    "marker",
    "mask",
    "metadata",
    "mpath",
    "path",
    "pattern",
    "polygon",
    "polyline",
    "radialgradient",
    "rect",
    "stop",
    "style",
    "switch",
    "symbol",
    "text",
    "textpath",
    "title",
    "tref",
    "tspan",
    "view",
    "vkern"
  ]);
  var svgFilters = freeze([
    "feBlend",
    "feColorMatrix",
    "feComponentTransfer",
    "feComposite",
    "feConvolveMatrix",
    "feDiffuseLighting",
    "feDisplacementMap",
    "feDistantLight",
    "feDropShadow",
    "feFlood",
    "feFuncA",
    "feFuncB",
    "feFuncG",
    "feFuncR",
    "feGaussianBlur",
    "feImage",
    "feMerge",
    "feMergeNode",
    "feMorphology",
    "feOffset",
    "fePointLight",
    "feSpecularLighting",
    "feSpotLight",
    "feTile",
    "feTurbulence"
  ]);
  var svgDisallowed = freeze([
    "animate",
    "color-profile",
    "cursor",
    "discard",
    "font-face",
    "font-face-format",
    "font-face-name",
    "font-face-src",
    "font-face-uri",
    "foreignobject",
    "hatch",
    "hatchpath",
    "mesh",
    "meshgradient",
    "meshpatch",
    "meshrow",
    "missing-glyph",
    "script",
    "set",
    "solidcolor",
    "unknown",
    "use"
  ]);
  var mathMl$1 = freeze([
    "math",
    "menclose",
    "merror",
    "mfenced",
    "mfrac",
    "mglyph",
    "mi",
    "mlabeledtr",
    "mmultiscripts",
    "mn",
    "mo",
    "mover",
    "mpadded",
    "mphantom",
    "mroot",
    "mrow",
    "ms",
    "mspace",
    "msqrt",
    "mstyle",
    "msub",
    "msup",
    "msubsup",
    "mtable",
    "mtd",
    "mtext",
    "mtr",
    "munder",
    "munderover",
    "mprescripts"
  ]);
  var mathMlDisallowed = freeze([
    "maction",
    "maligngroup",
    "malignmark",
    "mlongdiv",
    "mscarries",
    "mscarry",
    "msgroup",
    "mstack",
    "msline",
    "msrow",
    "semantics",
    "annotation",
    "annotation-xml",
    "none"
  ]);
  var text = freeze(["#text"]);
  var html = freeze([
    "accept",
    "action",
    "align",
    "alt",
    "autocapitalize",
    "autocomplete",
    "autopictureinpicture",
    "autoplay",
    "background",
    "bgcolor",
    "border",
    "capture",
    "cellpadding",
    "cellspacing",
    "checked",
    "cite",
    "class",
    "clear",
    "color",
    "cols",
    "colspan",
    "command",
    "commandfor",
    "controls",
    "controlslist",
    "coords",
    "crossorigin",
    "datetime",
    "decoding",
    "default",
    "dir",
    "disabled",
    "disablepictureinpicture",
    "disableremoteplayback",
    "download",
    "draggable",
    "enctype",
    "enterkeyhint",
    "exportparts",
    "face",
    "for",
    "headers",
    "height",
    "hidden",
    "high",
    "href",
    "hreflang",
    "id",
    "inert",
    "inputmode",
    "integrity",
    "ismap",
    "kind",
    "label",
    "lang",
    "list",
    "loading",
    "loop",
    "low",
    "max",
    "maxlength",
    "media",
    "method",
    "min",
    "minlength",
    "multiple",
    "muted",
    "name",
    "nonce",
    "noshade",
    "novalidate",
    "nowrap",
    "open",
    "optimum",
    "part",
    "pattern",
    "placeholder",
    "playsinline",
    "popover",
    "popovertarget",
    "popovertargetaction",
    "poster",
    "preload",
    "pubdate",
    "radiogroup",
    "readonly",
    "rel",
    "required",
    "rev",
    "reversed",
    "role",
    "rows",
    "rowspan",
    "spellcheck",
    "scope",
    "selected",
    "shape",
    "size",
    "sizes",
    "slot",
    "span",
    "srclang",
    "start",
    "src",
    "srcset",
    "step",
    "style",
    "summary",
    "tabindex",
    "title",
    "translate",
    "type",
    "usemap",
    "valign",
    "value",
    "width",
    "wrap",
    "xmlns"
  ]);
  var svg = freeze([
    "accent-height",
    "accumulate",
    "additive",
    "alignment-baseline",
    "amplitude",
    "ascent",
    "attributename",
    "attributetype",
    "azimuth",
    "basefrequency",
    "baseline-shift",
    "begin",
    "bias",
    "by",
    "class",
    "clip",
    "clippathunits",
    "clip-path",
    "clip-rule",
    "color",
    "color-interpolation",
    "color-interpolation-filters",
    "color-profile",
    "color-rendering",
    "cx",
    "cy",
    "d",
    "dx",
    "dy",
    "diffuseconstant",
    "direction",
    "display",
    "divisor",
    "dominant-baseline",
    "dur",
    "edgemode",
    "elevation",
    "end",
    "exponent",
    "fill",
    "fill-opacity",
    "fill-rule",
    "filter",
    "filterunits",
    "flood-color",
    "flood-opacity",
    "font-family",
    "font-size",
    "font-size-adjust",
    "font-stretch",
    "font-style",
    "font-variant",
    "font-weight",
    "fx",
    "fy",
    "g1",
    "g2",
    "glyph-name",
    "glyphref",
    "gradientunits",
    "gradienttransform",
    "height",
    "href",
    "id",
    "image-rendering",
    "in",
    "in2",
    "intercept",
    "k",
    "k1",
    "k2",
    "k3",
    "k4",
    "kerning",
    "keypoints",
    "keysplines",
    "keytimes",
    "lang",
    "lengthadjust",
    "letter-spacing",
    "kernelmatrix",
    "kernelunitlength",
    "lighting-color",
    "local",
    "marker-end",
    "marker-mid",
    "marker-start",
    "markerheight",
    "markerunits",
    "markerwidth",
    "maskcontentunits",
    "maskunits",
    "max",
    "mask",
    "mask-type",
    "media",
    "method",
    "mode",
    "min",
    "name",
    "numoctaves",
    "offset",
    "operator",
    "opacity",
    "order",
    "orient",
    "orientation",
    "origin",
    "overflow",
    "paint-order",
    "path",
    "pathlength",
    "patterncontentunits",
    "patterntransform",
    "patternunits",
    "pointer-events",
    "points",
    "preservealpha",
    "preserveaspectratio",
    "primitiveunits",
    "r",
    "rx",
    "ry",
    "radius",
    "refx",
    "refy",
    "repeatcount",
    "repeatdur",
    "restart",
    "result",
    "rotate",
    "scale",
    "seed",
    "shape-rendering",
    "slope",
    "specularconstant",
    "specularexponent",
    "spreadmethod",
    "startoffset",
    "stddeviation",
    "stitchtiles",
    "stop-color",
    "stop-opacity",
    "stroke-dasharray",
    "stroke-dashoffset",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-miterlimit",
    "stroke-opacity",
    "stroke",
    "stroke-width",
    "style",
    "surfacescale",
    "systemlanguage",
    "tabindex",
    "tablevalues",
    "targetx",
    "targety",
    "transform",
    "transform-origin",
    "text-anchor",
    "text-decoration",
    "text-orientation",
    "text-rendering",
    "textlength",
    "type",
    "u1",
    "u2",
    "unicode",
    "values",
    "vector-effect",
    "viewbox",
    "visibility",
    "version",
    "vert-adv-y",
    "vert-origin-x",
    "vert-origin-y",
    "width",
    "word-spacing",
    "wrap",
    "writing-mode",
    "xchannelselector",
    "ychannelselector",
    "x",
    "x1",
    "x2",
    "xmlns",
    "y",
    "y1",
    "y2",
    "z",
    "zoomandpan"
  ]);
  var mathMl = freeze([
    "accent",
    "accentunder",
    "align",
    "bevelled",
    "close",
    "columnalign",
    "columnlines",
    "columnspacing",
    "columnspan",
    "denomalign",
    "depth",
    "dir",
    "display",
    "displaystyle",
    "encoding",
    "fence",
    "frame",
    "height",
    "href",
    "id",
    "largeop",
    "length",
    "linethickness",
    "lquote",
    "lspace",
    "mathbackground",
    "mathcolor",
    "mathsize",
    "mathvariant",
    "maxsize",
    "minsize",
    "movablelimits",
    "notation",
    "numalign",
    "open",
    "rowalign",
    "rowlines",
    "rowspacing",
    "rowspan",
    "rspace",
    "rquote",
    "scriptlevel",
    "scriptminsize",
    "scriptsizemultiplier",
    "selection",
    "separator",
    "separators",
    "stretchy",
    "subscriptshift",
    "supscriptshift",
    "symmetric",
    "voffset",
    "width",
    "xmlns"
  ]);
  var xml = freeze([
    "xlink:href",
    "xml:id",
    "xlink:title",
    "xml:space",
    "xmlns:xlink"
  ]);
  var MUSTACHE_EXPR = seal(/{{[\w\W]*|^[\w\W]*}}/g);
  var ERB_EXPR = seal(/<%[\w\W]*|^[\w\W]*%>/g);
  var TMPLIT_EXPR = seal(/\${[\w\W]*/g);
  var TMPL_MARKER = seal(/{{|}}|\${|<%|%>/);
  var TMPL_MARKER_TRAILING = seal(/[{}%$<]+$/g);
  var NON_WHITESPACE = seal(/[^\t\n\f\r ]/);
  var NUL = seal(/\u0000/g);
  var DATA_ATTR = seal(/^data-[\-\w.\u00B7-\uFFFF]+$/);
  var ARIA_ATTR = seal(/^aria-[\-\w]+$/);
  var IS_ALLOWED_URI = seal(/^(?:(?:(?:f|ht)tps?|mailto|tel|callto|sms|cid|xmpp|matrix):|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i);
  var IS_SCRIPT_OR_DATA = seal(/^(?:\w+script|data):/i);
  var ATTR_WHITESPACE = seal(/[\u0000-\u0020\u00A0\u1680\u180E\u2000-\u2029\u205F\u3000]/g);
  var DOCTYPE_NAME = seal(/^html$/i);
  var CUSTOM_ELEMENT = seal(/^[a-z][.\w]*(-[.\w]+)+$/i);
  var ELEMENT_MARKUP_PROBE = seal(/<[/\w!]/g);
  var COMMENT_MARKUP_PROBE = seal(/<[/\w]/g);
  var COMMENT_UNSAFE = seal(/<[/\w]|^-?>|--!?>|<!-$/g);
  var FALLBACK_TAG_CLOSE = seal(/<\/no(script|embed|frames)/i);
  var SELF_CLOSING_TAG = seal(/\/>/i);
  var ATTR_VALUE_BREAKOUT = seal(/((--!?|])>)|<\/(style|script|title|xmp|textarea|noscript|iframe|noembed|noframes)/i);
  var LEADING_WHITESPACE = seal(/^[\r\n\t ]+/);
  function createInPlaceSanitizer(env) {
    const { getAttributes, getChildNodes, getParentNode, getShadowRoot, removeChild, MutationObserver: MutationObserver2, readNodeType, readNodeName, isDocumentFragment, stripAttributeNode, isPatchLinkageAttribute, transformCase, isAllowedAttribute, isSafeForXml, getRemoved, createNodeIterator, sanitizeNode, runShadowNodeHooks } = env;
    let visitedNodes = null;
    let returnCounts = null;
    const saveTracking = function saveTracking() {
      return {
        visitedNodes,
        returnCounts
      };
    };
    const startTracking = function startTracking() {
      visitedNodes = setCreate();
      returnCounts = mapCreate();
    };
    const restoreTracking = function restoreTracking(saved) {
      visitedNodes = saved.visitedNodes;
      returnCounts = saved.returnCounts;
    };
    const walkTree = function walkTree(root, visit) {
      let intoShadow = arguments.length > 2 && arguments[2] !== undefined ? arguments[2] : false;
      const stack = [root];
      while (stack.length > 0) {
        const node = stack.pop();
        if (visit(node) === false)
          continue;
        if (intoShadow && readNodeType(node) === NODE_TYPE.element) {
          const shadowRoot = getShadowRoot(node);
          if (isDocumentFragment(shadowRoot))
            stack.push(shadowRoot);
        }
        const childNodes = getChildNodes(node);
        if (childNodes)
          for (let i = childNodes.length - 1;i >= 0; --i)
            stack.push(childNodes[i]);
      }
    };
    const stripAttributes = function stripAttributes(element, keepAllowed) {
      const attributes = getAttributes(element);
      if (!attributes)
        return;
      for (let i = attributes.length - 1;i >= 0; --i) {
        const attribute = attributes[i];
        const name = attribute && attribute.name;
        if (typeof name === "string" && !(keepAllowed && isAllowedAttribute(name)))
          stripAttributeNode(element, attribute, name);
      }
    };
    const neutralizeSubtree = function neutralizeSubtree(root) {
      walkTree(root, (node) => {
        if (readNodeType(node) === NODE_TYPE.element)
          stripAttributes(node, true);
      });
    };
    const neutralizeRoot = function neutralizeRoot(root) {
      neutralizeSubtree(root);
      const childNodes = getChildNodes(root);
      if (childNodes)
        arrayForEach(arraySlice(childNodes), (child) => {
          try {
            removeChild(root, child);
          } catch (_) {}
        });
      if (readNodeType(root) === NODE_TYPE.element)
        stripAttributes(root, false);
    };
    const collectLiveNodes = function collectLiveNodes(root) {
      const nodes = [];
      walkTree(root, (node) => {
        nodes.push(node);
      }, true);
      return nodes;
    };
    const observeMirrorTargets = function observeMirrorTargets(before) {
      let observer = null;
      if (!MutationObserver2)
        return observer;
      arrayForEach(before, (node) => {
        if (readNodeType(node) === NODE_TYPE.element && transformCase(readNodeName(node)) === "selectedcontent") {
          observer = observer || new MutationObserver2(() => {
            return;
          });
          observer.observe(node, { childList: true });
        }
      });
      return observer;
    };
    const neutralizeMirrorCopies = function neutralizeMirrorCopies(observer) {
      arrayForEach(observer.takeRecords(), (record) => {
        arrayForEach(record.addedNodes, neutralizeSubtree);
        arrayForEach(record.removedNodes, neutralizeSubtree);
      });
      observer.disconnect();
    };
    const neutralizeEscapedElements = function neutralizeEscapedElements(root, before) {
      const reachable = setCreate();
      arrayForEach(collectLiveNodes(root), (node) => {
        if (readNodeType(node) === NODE_TYPE.element)
          setAdd(reachable, node);
      });
      arrayForEach(before, (node) => {
        if (readNodeType(node) === NODE_TYPE.element && !setHas(reachable, node))
          stripAttributes(node, true);
      });
    };
    const neutralizeDiscarded = function neutralizeDiscarded(root, before) {
      let rootRemoved = false;
      arrayForEach(getRemoved(), (entry) => {
        if (entry.element) {
          rootRemoved = rootRemoved || entry.element === root;
          neutralizeSubtree(entry.element);
        }
      });
      neutralizeEscapedElements(root, before);
      return rootRemoved;
    };
    const failClosed = function failClosed(root, before) {
      neutralizeRoot(root);
      neutralizeDiscarded(root, before);
    };
    const MAX_UNVISITED_ROUNDS = 8;
    const TREE_KEPT_CHANGING = "the tree kept changing during in-place sanitization; refusing to return it";
    const markVisited = function markVisited(node) {
      if (!visitedNodes)
        return;
      setAdd(visitedNodes, node);
      const returns = mapGet(returnCounts, node);
      if (returns === undefined)
        return;
      if (returns >= MAX_UNVISITED_ROUNDS)
        throw typeErrorCreate(TREE_KEPT_CHANGING);
      mapSet(returnCounts, node, returns + 1);
    };
    const unmarkVisited = function unmarkVisited(node) {
      if (!visitedNodes)
        return;
      setDelete(visitedNodes, node);
      if (mapGet(returnCounts, node) === undefined)
        mapSet(returnCounts, node, 0);
    };
    const sanitizeUnvisitedIn = function sanitizeUnvisitedIn(container, inShadow, root, original) {
      const iterator = createNodeIterator(container);
      let node;
      while (node = iterator.nextNode()) {
        if (!setHas(original, node) || setHas(visitedNodes, node))
          continue;
        if (inShadow)
          runShadowNodeHooks(node);
        sanitizeNode(node, root);
      }
    };
    return {
      saveTracking,
      startTracking,
      restoreTracking,
      markVisited,
      unmarkVisited,
      neutralizeSubtree,
      neutralizePatchLinkage: function neutralizePatchLinkage(root) {
        if (!isSafeForXml())
          return;
        walkTree(root, (node) => {
          const nodeType = readNodeType(node);
          if (nodeType === NODE_TYPE.processingInstruction || nodeType === NODE_TYPE.comment && regExpTest(COMMENT_MARKUP_PROBE, node.data)) {
            const parentNode = node === root ? null : getParentNode(node);
            if (parentNode) {
              arrayPush(getRemoved(), { element: node });
              removeChild(parentNode, node);
            }
            return false;
          }
          if (nodeType === NODE_TYPE.element) {
            const element = node;
            const lcTag = transformCase(readNodeName(node));
            try {
              if (element.hasAttribute && element.hasAttribute("patchsrc"))
                element.removeAttribute("patchsrc");
              if (element.hasAttribute && element.hasAttribute("for") && isPatchLinkageAttribute("for", lcTag))
                element.removeAttribute("for");
            } catch (_) {}
          }
          return true;
        });
      },
      collectLiveNodes,
      observeMirrorTargets,
      neutralizeMirrorCopies,
      sanitizeUnvisitedNodes: function sanitizeUnvisitedNodes(root, before) {
        const visited = visitedNodes;
        let original = null;
        const getOriginal = () => {
          if (!original) {
            original = setCreate();
            arrayForEach(before, (beforeNode) => {
              setAdd(original, beforeNode);
            });
          }
          return original;
        };
        for (let round = 0;; round++) {
          const live = collectLiveNodes(root);
          const containers = [root];
          let pending = false;
          arrayForEach(live, (node) => {
            if (readNodeType(node) === NODE_TYPE.documentFragment)
              arrayPush(containers, node);
            else if (!pending && !setHas(visited, node))
              pending = setHas(getOriginal(), node);
          });
          if (!pending)
            return;
          if (round >= MAX_UNVISITED_ROUNDS)
            throw typeErrorCreate(TREE_KEPT_CHANGING);
          arrayForEach(containers, (container, index) => {
            sanitizeUnvisitedIn(container, index > 0, root, getOriginal());
          });
        }
      },
      neutralizeDiscarded,
      failClosed
    };
  }
  var LITERAL_TEXT_ELEMENTS = freeze(addToSet({}, [
    "style",
    "script",
    "xmp",
    "iframe",
    "noembed",
    "noframes",
    "plaintext",
    "noscript"
  ]));
  var ESCAPABLE_TEXT_ELEMENTS = freeze(addToSet({}, ["textarea", "title"]));
  var VOID_ELEMENTS = freeze(addToSet({}, [
    "area",
    "base",
    "basefont",
    "bgsound",
    "br",
    "col",
    "embed",
    "frame",
    "hr",
    "img",
    "input",
    "keygen",
    "link",
    "meta",
    "param",
    "source",
    "track",
    "wbr"
  ]));
  var getGlobal = function getGlobal() {
    return typeof window === "undefined" ? null : window;
  };
  var _createTrustedTypesPolicy = function _createTrustedTypesPolicy(trustedTypes, purifyHostElement) {
    if (typeof trustedTypes !== "object" || typeof trustedTypes.createPolicy !== "function")
      return null;
    let suffix = null;
    const ATTR_NAME = "data-tt-policy-suffix";
    if (purifyHostElement && purifyHostElement.hasAttribute(ATTR_NAME))
      suffix = purifyHostElement.getAttribute(ATTR_NAME);
    const policyName = "dompurify" + (suffix ? "#" + suffix : "");
    try {
      return trustedTypes.createPolicy(policyName, {
        createHTML(html) {
          return html;
        },
        createScriptURL(scriptUrl) {
          return scriptUrl;
        }
      });
    } catch (_) {
      console.warn("TrustedTypes policy " + policyName + " could not be created.");
      return null;
    }
  };
  var _createHooksMap = function _createHooksMap() {
    return {
      afterSanitizeAttributes: [],
      afterSanitizeElements: [],
      afterSanitizeShadowDOM: [],
      beforeSanitizeAttributes: [],
      beforeSanitizeElements: [],
      beforeSanitizeShadowDOM: [],
      uponSanitizeAttribute: [],
      uponSanitizeElement: [],
      uponSanitizeShadowNode: []
    };
  };
  var _resolveSetOption = function _resolveSetOption(cfg, key, fallback, options) {
    return objectHasOwnProperty(cfg, key) && arrayIsArray(cfg[key]) ? addToSet(options.base ? cloneSet(options.base) : {}, cfg[key], options.transform) : fallback;
  };
  var _resolveObjectOption = function _resolveObjectOption(cfg, key, fallback) {
    const value = objectHasOwnProperty(cfg, key) ? cfg[key] : undefined;
    return value && typeof value === "object" ? clone(value) : fallback;
  };
  function createDOMPurify() {
    let window2 = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : getGlobal();
    const DOMPurify2 = (root) => createDOMPurify(root);
    DOMPurify2.version = "3.5.2";
    DOMPurify2.removed = [];
    if (!window2 || !window2.document || window2.document.nodeType !== NODE_TYPE.document || !window2.Element) {
      DOMPurify2.isSupported = false;
      return DOMPurify2;
    }
    let document2 = window2.document;
    const originalDocument = document2;
    const { HTMLTemplateElement, Node: Node2, Element: Element2, NodeFilter: NodeFilter2, DOMParser, MutationObserver: MutationObserver2, trustedTypes } = window2;
    const ElementPrototype = Element2.prototype;
    const removeChild = lookupGetter(ElementPrototype, "removeChild");
    const removeAttributeNode = lookupGetter(ElementPrototype, "removeAttributeNode");
    const getNextSibling = lookupGetter(ElementPrototype, "nextSibling");
    const closest = lookupGetter(ElementPrototype, "closest");
    const getChildNodes = lookupGetter(ElementPrototype, "childNodes");
    const getParentNode = lookupGetter(ElementPrototype, "parentNode");
    const getShadowRoot = lookupGetter(ElementPrototype, "shadowRoot");
    const getAttributes = lookupGetter(ElementPrototype, "attributes");
    const getNodeType = Node2 && Node2.prototype ? lookupGetter(Node2.prototype, "nodeType") : null;
    const getNodeName = Node2 && Node2.prototype ? lookupGetter(Node2.prototype, "nodeName") : null;
    const getOwnerDocument = Node2 && Node2.prototype ? lookupGetter(Node2.prototype, "ownerDocument") : null;
    const _readNodeType = function _readNodeType(node) {
      return getNodeType ? getNodeType(node) : node.nodeType;
    };
    const _readNodeName = function _readNodeName(node) {
      return getNodeName ? getNodeName(node) : node.nodeName;
    };
    const hostScript = originalDocument.currentScript;
    const currentScript = hostScript && getNodeName && stringToLowerCase(getNodeName(hostScript)) === "script" ? hostScript : null;
    const getNamespaceURI = lookupAccessor(ElementPrototype, "namespaceURI");
    const _readNamespaceURI = function _readNamespaceURI(element) {
      return getNamespaceURI ? getNamespaceURI(element) : element.namespaceURI;
    };
    const _readAttributes = function _readAttributes(node) {
      return _readNodeType(node) === NODE_TYPE.element ? getAttributes(node) : null;
    };
    if (typeof HTMLTemplateElement === "function") {
      const template = document2.createElement("template");
      if (template.content && template.content.ownerDocument)
        document2 = template.content.ownerDocument;
    }
    let trustedTypesPolicy;
    let emptyHTML = "";
    let defaultTrustedTypesPolicy;
    let defaultTrustedTypesPolicyResolved = false;
    let IN_TRUSTED_TYPES_POLICY = 0;
    const _assertNotInTrustedTypesPolicy = function _assertNotInTrustedTypesPolicy() {
      if (IN_TRUSTED_TYPES_POLICY > 0)
        throw typeErrorCreate('A configured TRUSTED_TYPES_POLICY callback (createHTML or createScriptURL) must not call DOMPurify.sanitize, as that causes infinite recursion. Do not pass a policy whose callbacks wrap DOMPurify as TRUSTED_TYPES_POLICY; see the "DOMPurify and Trusted Types" section of the README.');
    };
    const _callTrustedTypesPolicy = function _callTrustedTypesPolicy(method, value) {
      _assertNotInTrustedTypesPolicy();
      IN_TRUSTED_TYPES_POLICY++;
      try {
        return trustedTypesPolicy[method](value);
      } finally {
        IN_TRUSTED_TYPES_POLICY--;
      }
    };
    const _createTrustedHTML = function _createTrustedHTML(html) {
      return _callTrustedTypesPolicy("createHTML", html);
    };
    const _createTrustedScriptURL = function _createTrustedScriptURL(scriptUrl) {
      return _callTrustedTypesPolicy("createScriptURL", scriptUrl);
    };
    const _signOutput = function _signOutput(html) {
      return trustedTypesPolicy && RETURN_TRUSTED_TYPE ? _createTrustedHTML(html) : html;
    };
    const _getDefaultTrustedTypesPolicy = function _getDefaultTrustedTypesPolicy() {
      if (!defaultTrustedTypesPolicyResolved) {
        defaultTrustedTypesPolicy = _createTrustedTypesPolicy(trustedTypes, currentScript);
        defaultTrustedTypesPolicyResolved = true;
      }
      return defaultTrustedTypesPolicy;
    };
    const _document = document2, { implementation, createNodeIterator, createDocumentFragment, getElementsByTagName } = _document;
    const importNode = originalDocument.importNode;
    let hooks = _createHooksMap();
    DOMPurify2.isSupported = Boolean(implementation) && typeof implementation.createDocument === "function";
    const MUSTACHE_EXPR$1 = MUSTACHE_EXPR, ERB_EXPR$1 = ERB_EXPR, TMPLIT_EXPR$1 = TMPLIT_EXPR, DATA_ATTR$1 = DATA_ATTR, ARIA_ATTR$1 = ARIA_ATTR, IS_SCRIPT_OR_DATA$1 = IS_SCRIPT_OR_DATA, ATTR_WHITESPACE$1 = ATTR_WHITESPACE, CUSTOM_ELEMENT$1 = CUSTOM_ELEMENT;
    let IS_ALLOWED_URI$1 = IS_ALLOWED_URI;
    let ALLOWED_TAGS = null;
    const DEFAULT_ALLOWED_TAGS = addToSet({}, [
      ...html$1,
      ...svg$1,
      ...svgFilters,
      ...mathMl$1,
      ...text
    ]);
    let ALLOWED_ATTR = null;
    const DEFAULT_ALLOWED_ATTR = addToSet({}, [
      ...html,
      ...svg,
      ...mathMl,
      ...xml
    ]);
    let CUSTOM_ELEMENT_HANDLING = null;
    let FORBID_TAGS = null;
    let FORBID_ATTR = null;
    let extraTagCheck = null;
    let extraAttrCheck = null;
    let ALLOW_ARIA_ATTR = true;
    let ALLOW_DATA_ATTR = true;
    let ALLOW_UNKNOWN_PROTOCOLS = false;
    let ALLOW_SELF_CLOSE_IN_ATTR = true;
    let SAFE_FOR_TEMPLATES = false;
    let SAFE_FOR_XML = true;
    let WHOLE_DOCUMENT = false;
    let SET_CONFIG = false;
    let SET_CONFIG_ALLOWED_TAGS = null;
    let SET_CONFIG_ALLOWED_ATTR = null;
    let FORCE_BODY = false;
    let RETURN_DOM = false;
    let RETURN_DOM_FRAGMENT = false;
    let RETURN_TRUSTED_TYPE = false;
    let SANITIZE_DOM = true;
    let SANITIZE_NAMED_PROPS = false;
    const SANITIZE_NAMED_PROPS_PREFIX = "user-content-";
    let KEEP_CONTENT = true;
    let IN_PLACE = false;
    let SANITIZED_SHADOW_ROOTS = null;
    let USE_PROFILES = false;
    let FORBID_CONTENTS = null;
    const DEFAULT_FORBID_CONTENTS = addToSet({}, [
      "annotation-xml",
      "audio",
      "colgroup",
      "desc",
      "foreignobject",
      "head",
      "iframe",
      "math",
      "mi",
      "mn",
      "mo",
      "ms",
      "mtext",
      "noembed",
      "noframes",
      "noscript",
      "plaintext",
      "script",
      "selectedcontent",
      "style",
      "svg",
      "template",
      "thead",
      "title",
      "video",
      "xmp"
    ]);
    let DATA_URI_TAGS = null;
    const DEFAULT_DATA_URI_TAGS = addToSet({}, [
      "audio",
      "video",
      "img",
      "source",
      "image",
      "track"
    ]);
    let URI_SAFE_ATTRIBUTES = null;
    const DEFAULT_URI_SAFE_ATTRIBUTES = addToSet({}, [
      "alt",
      "class",
      "for",
      "id",
      "label",
      "name",
      "pattern",
      "placeholder",
      "role",
      "summary",
      "title",
      "value",
      "style",
      "xmlns"
    ]);
    const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
    const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
    const HTML_NAMESPACE = "http://www.w3.org/1999/xhtml";
    let NAMESPACE = HTML_NAMESPACE;
    let ALLOWED_NAMESPACES = null;
    const DEFAULT_ALLOWED_NAMESPACES = addToSet({}, [
      MATHML_NAMESPACE,
      SVG_NAMESPACE,
      HTML_NAMESPACE
    ], stringToString);
    const DEFAULT_MATHML_TEXT_INTEGRATION_POINTS = freeze(addToSet({}, [
      "mi",
      "mo",
      "mn",
      "ms",
      "mtext"
    ]));
    let MATHML_TEXT_INTEGRATION_POINTS = null;
    const DEFAULT_HTML_INTEGRATION_POINTS = freeze(addToSet({}, ["annotation-xml"]));
    let HTML_INTEGRATION_POINTS = null;
    const DEFAULT_CUSTOM_ELEMENT_HANDLING = freeze(create(null));
    const COMMON_SVG_AND_HTML_ELEMENTS = addToSet({}, [
      "title",
      "style",
      "font",
      "a",
      "script"
    ]);
    let PARSER_MEDIA_TYPE = null;
    const SUPPORTED_PARSER_MEDIA_TYPES = ["application/xhtml+xml", "text/html"];
    const DEFAULT_PARSER_MEDIA_TYPE = "text/html";
    let transformCaseFunc = null;
    let CONFIG = null;
    let ACTIVE_CONFIG = null;
    const formElement = document2.createElement("form");
    const isRegexOrFunction = function isRegexOrFunction(testValue) {
      return testValue instanceof RegExp || testValue instanceof Function;
    };
    const _parseConfig = function _parseConfig() {
      let cfg = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : {};
      if (!cfg || typeof cfg !== "object")
        cfg = {};
      cfg = clone(cfg);
      PARSER_MEDIA_TYPE = SUPPORTED_PARSER_MEDIA_TYPES.indexOf(cfg.PARSER_MEDIA_TYPE) === -1 ? DEFAULT_PARSER_MEDIA_TYPE : cfg.PARSER_MEDIA_TYPE;
      transformCaseFunc = PARSER_MEDIA_TYPE === "application/xhtml+xml" ? stringToString : stringToLowerCase;
      ALLOWED_TAGS = _resolveSetOption(cfg, "ALLOWED_TAGS", DEFAULT_ALLOWED_TAGS, { transform: transformCaseFunc });
      ALLOWED_ATTR = _resolveSetOption(cfg, "ALLOWED_ATTR", DEFAULT_ALLOWED_ATTR, { transform: transformCaseFunc });
      ALLOWED_NAMESPACES = _resolveSetOption(cfg, "ALLOWED_NAMESPACES", DEFAULT_ALLOWED_NAMESPACES, { transform: stringToString });
      URI_SAFE_ATTRIBUTES = _resolveSetOption(cfg, "ADD_URI_SAFE_ATTR", DEFAULT_URI_SAFE_ATTRIBUTES, {
        transform: transformCaseFunc,
        base: DEFAULT_URI_SAFE_ATTRIBUTES
      });
      DATA_URI_TAGS = _resolveSetOption(cfg, "ADD_DATA_URI_TAGS", DEFAULT_DATA_URI_TAGS, {
        transform: transformCaseFunc,
        base: DEFAULT_DATA_URI_TAGS
      });
      FORBID_CONTENTS = _resolveSetOption(cfg, "FORBID_CONTENTS", DEFAULT_FORBID_CONTENTS, { transform: transformCaseFunc });
      FORBID_TAGS = _resolveSetOption(cfg, "FORBID_TAGS", create(null), { transform: transformCaseFunc });
      FORBID_ATTR = _resolveSetOption(cfg, "FORBID_ATTR", create(null), { transform: transformCaseFunc });
      USE_PROFILES = objectHasOwnProperty(cfg, "USE_PROFILES") ? cfg.USE_PROFILES && typeof cfg.USE_PROFILES === "object" ? clone(cfg.USE_PROFILES) : cfg.USE_PROFILES : false;
      ALLOW_ARIA_ATTR = cfg.ALLOW_ARIA_ATTR !== false;
      ALLOW_DATA_ATTR = cfg.ALLOW_DATA_ATTR !== false;
      ALLOW_UNKNOWN_PROTOCOLS = cfg.ALLOW_UNKNOWN_PROTOCOLS || false;
      ALLOW_SELF_CLOSE_IN_ATTR = cfg.ALLOW_SELF_CLOSE_IN_ATTR !== false;
      SAFE_FOR_TEMPLATES = cfg.SAFE_FOR_TEMPLATES || false;
      SAFE_FOR_XML = cfg.SAFE_FOR_XML !== false;
      WHOLE_DOCUMENT = cfg.WHOLE_DOCUMENT || false;
      RETURN_DOM = cfg.RETURN_DOM || false;
      RETURN_DOM_FRAGMENT = cfg.RETURN_DOM_FRAGMENT || false;
      RETURN_TRUSTED_TYPE = cfg.RETURN_TRUSTED_TYPE || false;
      FORCE_BODY = cfg.FORCE_BODY || false;
      SANITIZE_DOM = cfg.SANITIZE_DOM !== false;
      SANITIZE_NAMED_PROPS = cfg.SANITIZE_NAMED_PROPS || false;
      KEEP_CONTENT = cfg.KEEP_CONTENT !== false;
      IN_PLACE = cfg.IN_PLACE || false;
      IS_ALLOWED_URI$1 = isRegex(cfg.ALLOWED_URI_REGEXP) ? cfg.ALLOWED_URI_REGEXP : IS_ALLOWED_URI;
      NAMESPACE = typeof cfg.NAMESPACE === "string" ? cfg.NAMESPACE : HTML_NAMESPACE;
      MATHML_TEXT_INTEGRATION_POINTS = _resolveObjectOption(cfg, "MATHML_TEXT_INTEGRATION_POINTS", DEFAULT_MATHML_TEXT_INTEGRATION_POINTS);
      HTML_INTEGRATION_POINTS = _resolveObjectOption(cfg, "HTML_INTEGRATION_POINTS", DEFAULT_HTML_INTEGRATION_POINTS);
      const customElementHandling = _resolveObjectOption(cfg, "CUSTOM_ELEMENT_HANDLING", DEFAULT_CUSTOM_ELEMENT_HANDLING);
      CUSTOM_ELEMENT_HANDLING = create(null);
      if (objectHasOwnProperty(customElementHandling, "tagNameCheck") && isRegexOrFunction(customElementHandling.tagNameCheck))
        CUSTOM_ELEMENT_HANDLING.tagNameCheck = customElementHandling.tagNameCheck;
      if (objectHasOwnProperty(customElementHandling, "attributeNameCheck") && isRegexOrFunction(customElementHandling.attributeNameCheck))
        CUSTOM_ELEMENT_HANDLING.attributeNameCheck = customElementHandling.attributeNameCheck;
      if (objectHasOwnProperty(customElementHandling, "allowCustomizedBuiltInElements") && typeof customElementHandling.allowCustomizedBuiltInElements === "boolean")
        CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements = customElementHandling.allowCustomizedBuiltInElements;
      seal(CUSTOM_ELEMENT_HANDLING);
      if (SAFE_FOR_TEMPLATES)
        ALLOW_DATA_ATTR = false;
      if (RETURN_DOM_FRAGMENT)
        RETURN_DOM = true;
      if (USE_PROFILES) {
        if ((objectHasOwnProperty(cfg, "ALLOWED_TAGS") || objectHasOwnProperty(cfg, "ALLOWED_ATTR")) && typeof console !== "undefined" && typeof console.warn === "function")
          console.warn("DOMPurify: USE_PROFILES overrides ALLOWED_TAGS and ALLOWED_ATTR. Do not use these options together.");
        ALLOWED_TAGS = addToSet({}, text);
        ALLOWED_ATTR = create(null);
        if (USE_PROFILES.html === true) {
          addToSet(ALLOWED_TAGS, html$1);
          addToSet(ALLOWED_ATTR, html);
        }
        if (USE_PROFILES.svg === true) {
          addToSet(ALLOWED_TAGS, svg$1);
          addToSet(ALLOWED_ATTR, svg);
          addToSet(ALLOWED_ATTR, xml);
        }
        if (USE_PROFILES.svgFilters === true) {
          addToSet(ALLOWED_TAGS, svgFilters);
          addToSet(ALLOWED_ATTR, svg);
          addToSet(ALLOWED_ATTR, xml);
        }
        if (USE_PROFILES.mathMl === true) {
          addToSet(ALLOWED_TAGS, mathMl$1);
          addToSet(ALLOWED_ATTR, mathMl);
          addToSet(ALLOWED_ATTR, xml);
        }
      }
      extraTagCheck = null;
      extraAttrCheck = null;
      if (objectHasOwnProperty(cfg, "ADD_TAGS")) {
        if (typeof cfg.ADD_TAGS === "function")
          extraTagCheck = cfg.ADD_TAGS;
        else if (arrayIsArray(cfg.ADD_TAGS)) {
          if (ALLOWED_TAGS === DEFAULT_ALLOWED_TAGS)
            ALLOWED_TAGS = cloneSet(ALLOWED_TAGS);
          addToSet(ALLOWED_TAGS, cfg.ADD_TAGS, transformCaseFunc);
        }
      }
      if (objectHasOwnProperty(cfg, "ADD_ATTR")) {
        if (typeof cfg.ADD_ATTR === "function")
          extraAttrCheck = cfg.ADD_ATTR;
        else if (arrayIsArray(cfg.ADD_ATTR)) {
          if (ALLOWED_ATTR === DEFAULT_ALLOWED_ATTR)
            ALLOWED_ATTR = cloneSet(ALLOWED_ATTR);
          addToSet(ALLOWED_ATTR, cfg.ADD_ATTR, transformCaseFunc);
        }
      }
      if (objectHasOwnProperty(cfg, "ADD_FORBID_CONTENTS") && arrayIsArray(cfg.ADD_FORBID_CONTENTS)) {
        if (FORBID_CONTENTS === DEFAULT_FORBID_CONTENTS)
          FORBID_CONTENTS = cloneSet(FORBID_CONTENTS);
        addToSet(FORBID_CONTENTS, cfg.ADD_FORBID_CONTENTS, transformCaseFunc);
      }
      if (KEEP_CONTENT)
        ALLOWED_TAGS["#text"] = true;
      if (WHOLE_DOCUMENT)
        addToSet(ALLOWED_TAGS, [
          "html",
          "head",
          "body"
        ]);
      if (ALLOWED_TAGS.table) {
        ALLOWED_TAGS.tbody = true;
        delete FORBID_TAGS.tbody;
      }
      if (cfg.TRUSTED_TYPES_POLICY) {
        if (typeof cfg.TRUSTED_TYPES_POLICY.createHTML !== "function")
          throw typeErrorCreate('TRUSTED_TYPES_POLICY configuration option must provide a "createHTML" hook.');
        if (typeof cfg.TRUSTED_TYPES_POLICY.createScriptURL !== "function")
          throw typeErrorCreate('TRUSTED_TYPES_POLICY configuration option must provide a "createScriptURL" hook.');
        const previousTrustedTypesPolicy = trustedTypesPolicy;
        trustedTypesPolicy = cfg.TRUSTED_TYPES_POLICY;
        try {
          emptyHTML = _createTrustedHTML("");
        } catch (error) {
          trustedTypesPolicy = previousTrustedTypesPolicy;
          throw error;
        }
      } else if (cfg.TRUSTED_TYPES_POLICY === null) {
        trustedTypesPolicy = undefined;
        emptyHTML = "";
      } else {
        if (trustedTypesPolicy === undefined)
          trustedTypesPolicy = _getDefaultTrustedTypesPolicy();
        if (trustedTypesPolicy && typeof emptyHTML === "string")
          emptyHTML = _createTrustedHTML("");
      }
      CONFIG = freeze(cfg);
    };
    const ALL_SVG_TAGS = addToSet({}, [
      ...svg$1,
      ...svgFilters,
      ...svgDisallowed
    ]);
    const ALL_MATHML_TAGS = addToSet({}, [...mathMl$1, ...mathMlDisallowed]);
    const _checkSvgNamespace = function _checkSvgNamespace(tagName, parentNamespace, parentTagName) {
      if (parentNamespace === HTML_NAMESPACE)
        return tagName === "svg";
      if (parentNamespace === MATHML_NAMESPACE)
        return tagName === "svg" && (parentTagName === "annotation-xml" || MATHML_TEXT_INTEGRATION_POINTS[parentTagName]);
      return Boolean(ALL_SVG_TAGS[tagName]);
    };
    const _checkMathMlNamespace = function _checkMathMlNamespace(tagName, parentNamespace, parentTagName) {
      if (parentNamespace === HTML_NAMESPACE)
        return tagName === "math";
      if (parentNamespace === SVG_NAMESPACE)
        return tagName === "math" && HTML_INTEGRATION_POINTS[parentTagName];
      return Boolean(ALL_MATHML_TAGS[tagName]);
    };
    const _checkHtmlNamespace = function _checkHtmlNamespace(tagName, parentNamespace, parentTagName) {
      if (parentNamespace === SVG_NAMESPACE && !HTML_INTEGRATION_POINTS[parentTagName])
        return false;
      if (parentNamespace === MATHML_NAMESPACE && !MATHML_TEXT_INTEGRATION_POINTS[parentTagName])
        return false;
      return !ALL_MATHML_TAGS[tagName] && (COMMON_SVG_AND_HTML_ELEMENTS[tagName] || !ALL_SVG_TAGS[tagName]);
    };
    const _checkValidNamespace = function _checkValidNamespace(element) {
      const elementNamespace = _readNamespaceURI(element);
      const tagName = stringToLowerCase(_readNodeName(element));
      const parentNode = getParentNode(element);
      let parentNamespace = NAMESPACE;
      let parentTagName = "template";
      if (parentNode && _readNodeType(parentNode) === NODE_TYPE.element) {
        parentNamespace = _readNamespaceURI(parentNode);
        parentTagName = stringToLowerCase(_readNodeName(parentNode));
      }
      if (!ALLOWED_NAMESPACES[elementNamespace])
        return false;
      if (elementNamespace === SVG_NAMESPACE)
        return _checkSvgNamespace(tagName, parentNamespace, parentTagName);
      if (elementNamespace === MATHML_NAMESPACE)
        return _checkMathMlNamespace(tagName, parentNamespace, parentTagName);
      if (elementNamespace === HTML_NAMESPACE)
        return _checkHtmlNamespace(tagName, parentNamespace, parentTagName);
      return PARSER_MEDIA_TYPE === "application/xhtml+xml";
    };
    const _forceRemove = function _forceRemove(node) {
      arrayPush(DOMPurify2.removed, { element: node });
      inPlaceTree.unmarkVisited(node);
      const parentNode = node ? getParentNode(node) : null;
      if (!parentNode)
        throw typeErrorCreate("a node selected for removal could not be detached from its tree and cannot be safely returned; refusing to sanitize in place");
      removeChild(parentNode, node);
    };
    const _stripAttributeNode = function _stripAttributeNode(element, attribute, name) {
      try {
        removeAttributeNode(element, attribute);
      } catch (_) {
        try {
          element.removeAttribute(name);
        } catch (_) {}
      }
    };
    const _removeAttribute = function _removeAttribute(name, element, attr) {
      if (!attr)
        try {
          attr = element.getAttributeNode(name);
        } catch (_) {
          attr = null;
        }
      arrayPush(DOMPurify2.removed, {
        attribute: attr || null,
        from: element
      });
      if (attr)
        _stripAttributeNode(element, attr, name);
      else
        try {
          element.removeAttribute(name);
        } catch (_) {}
      if (name === "is") {
        if (RETURN_DOM || RETURN_DOM_FRAGMENT)
          try {
            _forceRemove(element);
          } catch (_) {}
        else
          try {
            element.setAttribute(name, "");
          } catch (_) {}
      }
    };
    const _isPatchLinkageAttribute = function _isPatchLinkageAttribute(lcName, lcTag) {
      if (!SAFE_FOR_XML)
        return false;
      if (lcName === "patchsrc")
        return true;
      return lcName === "for" && lcTag !== "label" && lcTag !== "output";
    };
    const inPlaceTree = createInPlaceSanitizer({
      getAttributes,
      getChildNodes,
      getParentNode,
      getShadowRoot,
      removeChild,
      MutationObserver: MutationObserver2,
      readNodeType: _readNodeType,
      readNodeName: _readNodeName,
      isDocumentFragment: (value) => _isDocumentFragment(value),
      stripAttributeNode: _stripAttributeNode,
      isPatchLinkageAttribute: _isPatchLinkageAttribute,
      transformCase: (name) => transformCaseFunc(name),
      isAllowedAttribute: (name) => Boolean(ALLOWED_ATTR[transformCaseFunc(name)]),
      isSafeForXml: () => SAFE_FOR_XML,
      getRemoved: () => DOMPurify2.removed,
      createNodeIterator: (root) => _createNodeIterator(root),
      sanitizeNode(node, root) {
        _sanitizeNode(node, root);
      },
      runShadowNodeHooks(node) {
        _executeHooks(hooks.uponSanitizeShadowNode, node, null);
      }
    });
    const _removeForceBodyMarker = function _removeForceBodyMarker(body) {
      const marker = getChildNodes(body)[0];
      if (marker && stringToLowerCase(_readNodeName(marker)) === "remove")
        _forceRemove(marker);
    };
    const _initDocument = function _initDocument(dirty) {
      let doc = null;
      let leadingWhitespace = null;
      if (FORCE_BODY)
        dirty = "<remove></remove>" + dirty;
      else {
        const matches = stringMatch(dirty, LEADING_WHITESPACE);
        leadingWhitespace = matches && matches[0];
      }
      if (PARSER_MEDIA_TYPE === "application/xhtml+xml" && NAMESPACE === HTML_NAMESPACE)
        dirty = '<html xmlns="http://www.w3.org/1999/xhtml"><head></head><body>' + dirty + "</body></html>";
      const dirtyPayload = trustedTypesPolicy ? _createTrustedHTML(dirty) : dirty;
      if (NAMESPACE === HTML_NAMESPACE)
        try {
          doc = new DOMParser().parseFromString(dirtyPayload, PARSER_MEDIA_TYPE);
        } catch (_) {}
      if (!doc || !doc.documentElement) {
        doc = implementation.createDocument(NAMESPACE, "template", null);
        try {
          doc.documentElement.innerHTML = dirtyPayload;
        } catch (_) {}
      }
      const body = doc.body || doc.documentElement;
      if (FORCE_BODY)
        _removeForceBodyMarker(body);
      if (dirty && leadingWhitespace)
        body.insertBefore(document2.createTextNode(leadingWhitespace), body.childNodes[0] || null);
      if (NAMESPACE === HTML_NAMESPACE)
        return getElementsByTagName.call(doc, WHOLE_DOCUMENT ? "html" : "body")[0];
      return WHOLE_DOCUMENT ? doc.documentElement : body;
    };
    const _createNodeIterator = function _createNodeIterator(root) {
      let characterDataOnly = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : false;
      const doc = getOwnerDocument ? getOwnerDocument(root) : root.ownerDocument;
      return createNodeIterator.call(doc || root, root, (characterDataOnly ? 0 : NodeFilter2.SHOW_ELEMENT) | NodeFilter2.SHOW_COMMENT | NodeFilter2.SHOW_TEXT | NodeFilter2.SHOW_PROCESSING_INSTRUCTION | NodeFilter2.SHOW_CDATA_SECTION, null);
    };
    const _stripTemplateExpressions = function _stripTemplateExpressions(value) {
      value = stringReplace(value, MUSTACHE_EXPR$1, " ");
      value = stringReplace(value, ERB_EXPR$1, " ");
      value = stringReplace(value, TMPLIT_EXPR$1, " ");
      return value;
    };
    const _scrubTemplateExpressions2 = function _scrubTemplateExpressions(node) {
      var _node$querySelectorAl;
      _scrubOwnCharacterData(node);
      const templates = (_node$querySelectorAl = node.querySelectorAll) === null || _node$querySelectorAl === undefined ? undefined : _node$querySelectorAl.call(node, "template");
      if (templates)
        arrayForEach(templates, (tmpl) => {
          if (_isDocumentFragment(tmpl.content))
            _scrubTemplateExpressions2(tmpl.content);
        });
    };
    const TABLE_STRUCTURE = "table,tbody,thead,tfoot,tr,colgroup";
    const TABLE_REORDERING_PARTS = "caption caption,caption col,caption colgroup,caption tbody,caption td,caption tfoot,caption th,caption thead,caption tr,td caption,td col,td colgroup,td tbody,td td,td tfoot,td th,td thead,td tr,th caption,th col,th colgroup,th tbody,th td,th tfoot,th th,th thead,th tr";
    const TABLE_CONTENT = addToSet({}, [
      "caption",
      "colgroup",
      "col",
      "thead",
      "tbody",
      "tfoot",
      "tr",
      "td",
      "th",
      "style",
      "script",
      "template"
    ]);
    const _fosterTableContent = function _fosterTableContent(root) {
      var _root$querySelectorAl;
      if (PARSER_MEDIA_TYPE === "application/xhtml+xml")
        return;
      const structures = (_root$querySelectorAl = root.querySelectorAll) === null || _root$querySelectorAl === undefined ? undefined : _root$querySelectorAl.call(root, TABLE_STRUCTURE);
      if (!structures || structures.length === 0)
        return;
      arrayForEach(structures, (structure) => {
        arrayForEach(arraySlice(getChildNodes(structure)), (child) => {
          const nodeType = _readNodeType(child);
          if (!(nodeType === NODE_TYPE.text ? regExpTest(NON_WHITESPACE, child.data) : nodeType === NODE_TYPE.element && !TABLE_CONTENT[stringToLowerCase(_readNodeName(child))]))
            return;
          let table = structure;
          while (table && stringToLowerCase(_readNodeName(table)) !== "table")
            table = table === root ? null : getParentNode(table);
          const tableParent = table && table !== root ? getParentNode(table) : null;
          if (tableParent)
            try {
              tableParent.insertBefore(child, table);
            } catch (_) {}
        });
      });
    };
    const _tablePartReorders = function _tablePartReorders(root) {
      var _root$querySelectorAl2;
      if (PARSER_MEDIA_TYPE === "application/xhtml+xml")
        return false;
      const parts = (_root$querySelectorAl2 = root.querySelectorAll) === null || _root$querySelectorAl2 === undefined ? undefined : _root$querySelectorAl2.call(root, TABLE_REORDERING_PARTS);
      if (!parts || parts.length === 0)
        return false;
      let reorders = false;
      arrayForEach(parts, (part) => {
        if (reorders)
          return;
        const parent = getParentNode(part);
        const nearest = parent && _readNodeType(parent) === NODE_TYPE.element ? closest(parent, "table,caption,td,th") : null;
        if (nearest && stringToLowerCase(_readNodeName(nearest)) !== "table")
          reorders = true;
      });
      return reorders;
    };
    const MARKER_TAIL_CHARS = "{}%$<";
    const MARKER_HEAD_CHARS = "{}%>";
    const _mayFormMarker = function _mayFormMarker(trailing, leading) {
      return stringIndexOf(trailing, "{") !== -1 && stringIndexOf(leading, "{") !== -1 || stringIndexOf(trailing, "}") !== -1 && stringIndexOf(leading, "}") !== -1 || stringIndexOf(trailing, "$") !== -1 && stringIndexOf(leading, "{") !== -1 || stringIndexOf(trailing, "<") !== -1 && stringIndexOf(leading, "%") !== -1 || stringIndexOf(trailing, "%") !== -1 && stringIndexOf(leading, ">") !== -1;
    };
    const _scrubOwnCharacterData = function _scrubOwnCharacterData(node) {
      _fosterTableContent(node);
      node.normalize();
      const walker = _createNodeIterator(node, true);
      let previousText = null;
      const trailingHalfNodes = [];
      let trailingChars = "";
      let leadingChars = "";
      let currentNode = walker.nextNode();
      while (currentNode) {
        let data = currentNode.data;
        if (regExpTest(NUL, data)) {
          data = stringReplace(data, NUL, "");
          currentNode.data = data;
        }
        if (regExpTest(TMPL_MARKER, data)) {
          data = _stripTemplateExpressions(data);
          currentNode.data = data;
        }
        if (data && _readNodeType(currentNode) === NODE_TYPE.text) {
          const first = data[0];
          const last = data.slice(-1);
          if (stringIndexOf(MARKER_TAIL_CHARS, last) !== -1) {
            trailingChars += last;
            arrayPush(trailingHalfNodes, currentNode);
          }
          if (stringIndexOf(MARKER_HEAD_CHARS, first) !== -1)
            leadingChars += first;
          if (previousText) {
            const tail = previousText.data;
            const boundary = tail[tail.length - 1] + data[0];
            if (regExpTest(TMPL_MARKER, boundary))
              previousText.data = _stripTemplateExpressions(tail + data[0]);
          }
          previousText = currentNode;
        }
        currentNode = walker.nextNode();
      }
      if (_mayFormMarker(trailingChars, leadingChars) && _tablePartReorders(node))
        arrayForEach(trailingHalfNodes, (textNode) => {
          textNode.data = stringReplace(textNode.data, TMPL_MARKER_TRAILING, "");
        });
    };
    const _isClobbered = function _isClobbered(element) {
      const realTagName = getNodeName ? getNodeName(element) : null;
      if (typeof realTagName !== "string")
        return false;
      if (transformCaseFunc(realTagName) !== "form")
        return false;
      return typeof element.nodeName !== "string" || typeof element.textContent !== "string" || typeof element.removeChild !== "function" || element.attributes !== getAttributes(element) || typeof element.removeAttribute !== "function" || typeof element.removeAttributeNode !== "function" || typeof element.getAttributeNode !== "function" || typeof element.setAttribute !== "function" || typeof element.namespaceURI !== "string" || typeof element.insertBefore !== "function" || typeof element.hasChildNodes !== "function" || element.nodeType !== getNodeType(element) || element.childNodes !== getChildNodes(element);
    };
    const _nodeTypeOf = function _nodeTypeOf(value) {
      if (!getNodeType || typeof value !== "object" || value === null)
        return null;
      try {
        const nodeType = getNodeType(value);
        return typeof nodeType === "number" ? nodeType : null;
      } catch (_) {
        return null;
      }
    };
    const _isDocumentFragment = function _isDocumentFragment(value) {
      return _nodeTypeOf(value) === NODE_TYPE.documentFragment;
    };
    const _isNode = function _isNode(value) {
      return _nodeTypeOf(value) !== null;
    };
    function _executeHooks(hooks, currentNode, data) {
      if (hooks.length === 0)
        return;
      arrayForEach(hooks, (hook) => {
        hook.call(DOMPurify2, currentNode, data, CONFIG);
      });
    }
    const _isMalformedElement = function _isMalformedElement(currentNode, tagName) {
      const isVoid = Boolean(VOID_ELEMENTS[tagName]);
      const literal = Boolean(LITERAL_TEXT_ELEMENTS[tagName]);
      if (!isVoid && !literal && !ESCAPABLE_TEXT_ELEMENTS[tagName])
        return false;
      if (_readNamespaceURI(currentNode) !== HTML_NAMESPACE)
        return false;
      if (isVoid)
        return currentNode.hasChildNodes();
      if (_isNode(currentNode.firstElementChild))
        return true;
      return literal && typeof currentNode.textContent === "string" && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent);
    };
    const _isUnsafeNode = function _isUnsafeNode(currentNode, tagName, nodeType, root) {
      if (SAFE_FOR_XML && nodeType === NODE_TYPE.element && !(tagName === "body" && getParentNode(currentNode) === root) && currentNode.hasChildNodes() && !_isNode(currentNode.firstElementChild) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.textContent) && regExpTest(ELEMENT_MARKUP_PROBE, currentNode.innerHTML))
        return true;
      if (SAFE_FOR_XML && nodeType === NODE_TYPE.element && _isMalformedElement(currentNode, tagName))
        return true;
      if (nodeType === NODE_TYPE.processingInstruction)
        return true;
      if (SAFE_FOR_XML && nodeType === NODE_TYPE.comment && regExpTest(COMMENT_UNSAFE, currentNode.data))
        return true;
      return false;
    };
    const _matchesNameCheck = function _matchesNameCheck(check, name) {
      if (check instanceof RegExp)
        return regExpTest(check, name);
      if (check instanceof Function) {
        for (var _len = arguments.length, args = new Array(_len > 2 ? _len - 2 : 0), _key = 2;_key < _len; _key++)
          args[_key - 2] = arguments[_key];
        return Boolean(check(name, ...args));
      }
      return false;
    };
    const _sanitizeDisallowedNode = function _sanitizeDisallowedNode(currentNode, tagName, root) {
      if (!FORBID_TAGS[tagName] && _isBasicCustomElement(tagName) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, tagName))
        return false;
      if (KEEP_CONTENT && !FORBID_CONTENTS[tagName] && !FORBID_CONTENTS[stringToLowerCase(tagName)]) {
        const parentNode = getParentNode(currentNode);
        const childNodes = getChildNodes(currentNode);
        if (childNodes && parentNode && currentNode !== root) {
          const childCount = childNodes.length;
          for (let i = childCount - 1;i >= 0; --i)
            parentNode.insertBefore(childNodes[i], getNextSibling(currentNode));
        }
      }
      _forceRemove(currentNode);
      return true;
    };
    const _forkSharedAllowlist = function _forkSharedAllowlist(hookList, set, defaultSet, setConfigSet) {
      if (hookList.length === 0)
        return set;
      return set === defaultSet || set === setConfigSet ? cloneSet(set) : set;
    };
    const _handleHookDetachedNode = function _handleHookDetachedNode(currentNode, root) {
      if (currentNode === root || getParentNode(currentNode) !== null)
        return false;
      if (IN_PLACE)
        inPlaceTree.neutralizeSubtree(currentNode);
      inPlaceTree.unmarkVisited(currentNode);
      return true;
    };
    const _sanitizeElements = function _sanitizeElements(currentNode, root) {
      inPlaceTree.markVisited(currentNode);
      _executeHooks(hooks.beforeSanitizeElements, currentNode, null);
      if (_handleHookDetachedNode(currentNode, root))
        return true;
      if (_isClobbered(currentNode)) {
        _forceRemove(currentNode);
        return true;
      }
      const tagName = transformCaseFunc(_readNodeName(currentNode));
      const nodeType = _readNodeType(currentNode);
      ALLOWED_TAGS = _forkSharedAllowlist(hooks.uponSanitizeElement, ALLOWED_TAGS, DEFAULT_ALLOWED_TAGS, SET_CONFIG_ALLOWED_TAGS);
      _executeHooks(hooks.uponSanitizeElement, currentNode, {
        tagName,
        allowedTags: ALLOWED_TAGS
      });
      if (_handleHookDetachedNode(currentNode, root))
        return true;
      if (_isUnsafeNode(currentNode, tagName, nodeType, root)) {
        _forceRemove(currentNode);
        return true;
      }
      if ((FORBID_TAGS[tagName] || !ALLOWED_TAGS[tagName] && !(extraTagCheck && extraTagCheck(tagName))) && _sanitizeDisallowedNode(currentNode, tagName, root))
        return true;
      if (nodeType === NODE_TYPE.element && !_checkValidNamespace(currentNode)) {
        _forceRemove(currentNode);
        return true;
      }
      if ((tagName === "noscript" || tagName === "noembed" || tagName === "noframes") && regExpTest(FALLBACK_TAG_CLOSE, currentNode.innerHTML)) {
        _forceRemove(currentNode);
        return true;
      }
      if (SAFE_FOR_TEMPLATES && nodeType === NODE_TYPE.text) {
        const text = currentNode.textContent;
        const content = _stripTemplateExpressions(text);
        if (text !== content) {
          arrayPush(DOMPurify2.removed, { element: currentNode.cloneNode() });
          currentNode.textContent = content;
        }
      }
      _executeHooks(hooks.afterSanitizeElements, currentNode, null);
      return _handleHookDetachedNode(currentNode, root);
    };
    const _isValidAttribute = function _isValidAttribute(lcTag, lcName, value) {
      if (FORBID_ATTR[lcName])
        return false;
      if (_isPatchLinkageAttribute(lcName, lcTag))
        return false;
      if (SANITIZE_DOM && (lcName === "id" || lcName === "name") && ((value in document2) || (value in formElement)))
        return false;
      if (ALLOW_DATA_ATTR && regExpTest(DATA_ATTR$1, lcName))
        return true;
      if (ALLOW_ARIA_ATTR && regExpTest(ARIA_ATTR$1, lcName))
        return true;
      if (!(ALLOWED_ATTR[lcName] || extraAttrCheck && extraAttrCheck(lcName, lcTag)))
        return _isBasicCustomElement(lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, lcTag) && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.attributeNameCheck, lcName, lcTag) || lcName === "is" && CUSTOM_ELEMENT_HANDLING.allowCustomizedBuiltInElements && _matchesNameCheck(CUSTOM_ELEMENT_HANDLING.tagNameCheck, value);
      if (URI_SAFE_ATTRIBUTES[lcName])
        return true;
      const compactValue = stringReplace(value, ATTR_WHITESPACE$1, "");
      if (regExpTest(IS_ALLOWED_URI$1, compactValue))
        return true;
      if ((lcName === "src" || lcName === "xlink:href" || lcName === "href") && lcTag !== "script" && stringIndexOf(value, "data:") === 0 && DATA_URI_TAGS[lcTag])
        return true;
      if (ALLOW_UNKNOWN_PROTOCOLS && !regExpTest(IS_SCRIPT_OR_DATA$1, compactValue))
        return true;
      return !value;
    };
    const RESERVED_CUSTOM_ELEMENT_NAMES = addToSet({}, [
      "annotation-xml",
      "color-profile",
      "font-face",
      "font-face-format",
      "font-face-name",
      "font-face-src",
      "font-face-uri",
      "missing-glyph"
    ]);
    const _isBasicCustomElement = function _isBasicCustomElement(tagName) {
      return !RESERVED_CUSTOM_ELEMENT_NAMES[stringToLowerCase(tagName)] && regExpTest(CUSTOM_ELEMENT$1, tagName);
    };
    const _applyTrustedTypesToAttribute = function _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value) {
      if (trustedTypesPolicy && typeof trustedTypes === "object" && typeof trustedTypes.getAttributeType === "function" && !namespaceURI)
        switch (trustedTypes.getAttributeType(lcTag, lcName)) {
          case "TrustedHTML":
            return _createTrustedHTML(value);
          case "TrustedScriptURL":
            return _createTrustedScriptURL(value);
        }
      return value;
    };
    const _setAttributeValue = function _setAttributeValue(currentNode, name, namespaceURI, value) {
      try {
        if (namespaceURI)
          currentNode.setAttributeNS(namespaceURI, name, value);
        else
          currentNode.setAttribute(name, value);
        if (_isClobbered(currentNode)) {
          _forceRemove(currentNode);
          return false;
        }
        return true;
      } catch (_) {
        _removeAttribute(name, currentNode);
        return false;
      }
    };
    const _isUnsafeAttributeValue = function _isUnsafeAttributeValue(name, value) {
      if (SAFE_FOR_XML && regExpTest(ATTR_VALUE_BREAKOUT, value))
        return true;
      return stringToLowerCase(name) === "attributename" && stringIndexOf(value, "href") !== -1;
    };
    const _sanitizeAttributes = function _sanitizeAttributes(currentNode, root) {
      _executeHooks(hooks.beforeSanitizeAttributes, currentNode, null);
      if (_handleHookDetachedNode(currentNode, root))
        return;
      const attributes = _readAttributes(currentNode);
      if (!attributes || _isClobbered(currentNode))
        return;
      ALLOWED_ATTR = _forkSharedAllowlist(hooks.uponSanitizeAttribute, ALLOWED_ATTR, DEFAULT_ALLOWED_ATTR, SET_CONFIG_ALLOWED_ATTR);
      const hookEvent = {
        attrName: "",
        attrValue: "",
        keepAttr: true,
        allowedAttributes: ALLOWED_ATTR,
        forceKeepAttr: undefined
      };
      let l = attributes.length;
      const lcTag = transformCaseFunc(_readNodeName(currentNode));
      while (l--) {
        const attr = attributes[l];
        if (!attr)
          continue;
        const { name, namespaceURI, value: attrValue } = attr;
        const lcName = transformCaseFunc(name);
        const initValue = attrValue;
        let value = name === "value" ? initValue : stringTrim(initValue);
        let recreatedNamedProp = false;
        hookEvent.attrName = lcName;
        hookEvent.attrValue = value;
        hookEvent.keepAttr = true;
        hookEvent.forceKeepAttr = undefined;
        _executeHooks(hooks.uponSanitizeAttribute, currentNode, hookEvent);
        value = hookEvent.attrValue;
        if (SANITIZE_NAMED_PROPS && (lcName === "id" || lcName === "name") && stringIndexOf(value, SANITIZE_NAMED_PROPS_PREFIX) !== 0) {
          _removeAttribute(name, currentNode, attr);
          value = SANITIZE_NAMED_PROPS_PREFIX + value;
          recreatedNamedProp = true;
        }
        if (_isUnsafeAttributeValue(name, value)) {
          _removeAttribute(name, currentNode, attr);
          continue;
        }
        if (hookEvent.forceKeepAttr)
          continue;
        if (!hookEvent.keepAttr) {
          _removeAttribute(name, currentNode, attr);
          continue;
        }
        if (!ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value)) {
          _removeAttribute(name, currentNode, attr);
          continue;
        }
        if (SAFE_FOR_TEMPLATES)
          value = _stripTemplateExpressions(value);
        if (!_isValidAttribute(lcTag, lcName, value)) {
          _removeAttribute(name, currentNode, attr);
          continue;
        }
        value = _applyTrustedTypesToAttribute(lcTag, lcName, namespaceURI, value);
        if (value !== initValue) {
          if (_setAttributeValue(currentNode, name, namespaceURI, value) && recreatedNamedProp)
            arrayPop(DOMPurify2.removed);
        }
      }
      _executeHooks(hooks.afterSanitizeAttributes, currentNode, null);
      _handleHookDetachedNode(currentNode, root);
    };
    const _sanitizeNode = function _sanitizeNode(node, root) {
      _sanitizeElements(node, root);
      _sanitizeAttributes(node, root);
      if (_isDocumentFragment(node.content))
        _sanitizeShadowDOM2(node.content);
    };
    const _sanitizeMirrorCopies = function _sanitizeMirrorCopies(root) {
      var _root$querySelectorAl3;
      if (!ALLOWED_TAGS.selectedcontent && !extraTagCheck)
        return;
      const mirrors = (_root$querySelectorAl3 = root.querySelectorAll) === null || _root$querySelectorAl3 === undefined ? undefined : _root$querySelectorAl3.call(root, "selectedcontent");
      if (!mirrors || mirrors.length === 0)
        return;
      arrayForEach(arraySlice(mirrors), (mirror) => {
        const iterator = _createNodeIterator(mirror);
        let node = iterator.nextNode();
        while (node = iterator.nextNode())
          _sanitizeNode(node, mirror);
      });
    };
    const _isSanitizedShadowRoot = function _isSanitizedShadowRoot(shadowRoot) {
      return SANITIZED_SHADOW_ROOTS !== null && setHas(SANITIZED_SHADOW_ROOTS, shadowRoot);
    };
    const _sanitizeShadowDOM2 = function _sanitizeShadowDOM(fragment) {
      if (SANITIZED_SHADOW_ROOTS)
        setAdd(SANITIZED_SHADOW_ROOTS, fragment);
      let shadowNode = null;
      const shadowIterator = _createNodeIterator(fragment);
      _executeHooks(hooks.beforeSanitizeShadowDOM, fragment, null);
      while (shadowNode = shadowIterator.nextNode()) {
        _executeHooks(hooks.uponSanitizeShadowNode, shadowNode, null);
        _sanitizeNode(shadowNode, fragment);
        if (_readNodeType(shadowNode) === NODE_TYPE.element) {
          const innerSr = getShadowRoot(shadowNode);
          if (_isDocumentFragment(innerSr) && !_isSanitizedShadowRoot(innerSr)) {
            _sanitizeAttachedShadowRoots(innerSr);
            _sanitizeShadowDOM2(innerSr);
          }
        }
      }
      _sanitizeMirrorCopies(fragment);
      if (SAFE_FOR_TEMPLATES)
        _scrubOwnCharacterData(fragment);
      _executeHooks(hooks.afterSanitizeShadowDOM, fragment, null);
    };
    const _sanitizeAttachedShadowRoots = function _sanitizeAttachedShadowRoots(root) {
      const stack = [{
        node: root,
        shadow: null
      }];
      while (stack.length > 0) {
        const item = stack.pop();
        if (item.shadow) {
          if (!_isSanitizedShadowRoot(item.shadow))
            _sanitizeShadowDOM2(item.shadow);
          continue;
        }
        const node = item.node;
        const isElement = _readNodeType(node) === NODE_TYPE.element;
        const childNodes = getChildNodes(node);
        if (childNodes)
          for (let i = childNodes.length - 1;i >= 0; --i)
            stack.push({
              node: childNodes[i],
              shadow: null
            });
        if (isElement) {
          const rootName = getNodeName ? getNodeName(node) : null;
          if (typeof rootName === "string" && transformCaseFunc(rootName) === "template") {
            const content = node.content;
            if (_isDocumentFragment(content))
              stack.push({
                node: content,
                shadow: null
              });
          }
        }
        if (isElement) {
          const sr = getShadowRoot(node);
          if (_isDocumentFragment(sr))
            stack.push({
              node: null,
              shadow: sr
            }, {
              node: sr,
              shadow: null
            });
        }
      }
    };
    const _sanitize = function _sanitize(dirty) {
      let cfg = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      let body = null;
      let importedNode = null;
      let currentNode = null;
      let returnNode = null;
      if (!dirty)
        dirty = "";
      if (typeof dirty !== "string" && !_isNode(dirty)) {
        dirty = stringifyValue(dirty);
        if (typeof dirty !== "string")
          throw typeErrorCreate("dirty is not a string, aborting");
      }
      if (!DOMPurify2.isSupported)
        return dirty;
      if (SET_CONFIG) {
        ALLOWED_TAGS = SET_CONFIG_ALLOWED_TAGS;
        ALLOWED_ATTR = SET_CONFIG_ALLOWED_ATTR;
      } else
        _parseConfig(cfg);
      ACTIVE_CONFIG = CONFIG;
      DOMPurify2.removed = [];
      const inPlace = IN_PLACE && typeof dirty !== "string" && _isNode(dirty);
      let inPlaceNodes = [];
      const outerTracking = inPlaceTree.saveTracking();
      SANITIZED_SHADOW_ROOTS = _isNode(dirty) ? setCreate() : null;
      if (inPlace) {
        inPlaceTree.neutralizePatchLinkage(dirty);
        inPlaceNodes = inPlaceTree.collectLiveNodes(dirty);
        const nn = _readNodeName(dirty);
        if (typeof nn === "string") {
          const tagName = transformCaseFunc(nn);
          if (!ALLOWED_TAGS[tagName] || FORBID_TAGS[tagName]) {
            inPlaceTree.failClosed(dirty, inPlaceNodes);
            throw typeErrorCreate("root node is forbidden and cannot be sanitized in-place");
          }
        }
        if (_isClobbered(dirty)) {
          inPlaceTree.failClosed(dirty, inPlaceNodes);
          throw typeErrorCreate("root node is clobbered and cannot be sanitized in-place");
        }
        inPlaceTree.startTracking();
      } else if (_isNode(dirty)) {
        body = _initDocument("<!---->");
        const scratchDocument = body.ownerDocument;
        importedNode = scratchDocument.importNode(dirty, true);
        const isHtmlElement = importedNode.nodeType === NODE_TYPE.element && _readNamespaceURI(importedNode) === HTML_NAMESPACE;
        if (isHtmlElement && scratchDocument.body && importedNode.nodeName === "BODY") {
          scratchDocument.documentElement.replaceChild(importedNode, scratchDocument.body);
          body = importedNode;
        } else if (isHtmlElement && importedNode.nodeName === "HTML") {
          scratchDocument.replaceChild(importedNode, scratchDocument.documentElement);
          body = importedNode;
        } else
          body.appendChild(importedNode);
        _sanitizeAttachedShadowRoots(body);
      } else {
        if (!RETURN_DOM && !SAFE_FOR_TEMPLATES && !WHOLE_DOCUMENT && dirty.indexOf("<") === -1)
          return _signOutput(dirty);
        body = _initDocument(dirty);
        if (!body)
          return RETURN_DOM ? null : RETURN_TRUSTED_TYPE ? emptyHTML : "";
      }
      const walkRoot = inPlace ? dirty : body;
      let mirrorObserver = null;
      try {
        if (inPlace) {
          mirrorObserver = inPlaceTree.observeMirrorTargets(inPlaceNodes);
          _sanitizeAttachedShadowRoots(dirty);
        }
        const nodeIterator = _createNodeIterator(walkRoot);
        while (currentNode = nodeIterator.nextNode())
          _sanitizeNode(currentNode, walkRoot);
        if (inPlace)
          inPlaceTree.sanitizeUnvisitedNodes(dirty, inPlaceNodes);
        else
          _sanitizeMirrorCopies(body);
      } catch (error) {
        if (inPlace)
          inPlaceTree.failClosed(dirty, inPlaceNodes);
        throw error;
      } finally {
        if (mirrorObserver)
          inPlaceTree.neutralizeMirrorCopies(mirrorObserver);
        inPlaceTree.restoreTracking(outerTracking);
      }
      if (inPlace) {
        if (inPlaceTree.neutralizeDiscarded(dirty, inPlaceNodes))
          throw typeErrorCreate("a node selected for removal could not be safely returned; refusing to sanitize in place");
        if (SAFE_FOR_TEMPLATES)
          _scrubTemplateExpressions2(dirty);
        return dirty;
      }
      if (RETURN_DOM) {
        if (SAFE_FOR_TEMPLATES)
          _scrubTemplateExpressions2(body);
        if (RETURN_DOM_FRAGMENT) {
          returnNode = createDocumentFragment.call(body.ownerDocument);
          while (body.firstChild)
            returnNode.appendChild(body.firstChild);
        } else
          returnNode = body;
        if (ALLOWED_ATTR.shadowroot || ALLOWED_ATTR.shadowrootmode)
          returnNode = importNode.call(originalDocument, returnNode, true);
        return returnNode;
      }
      if (SAFE_FOR_TEMPLATES)
        _scrubOwnCharacterData(body);
      let serializedHTML = WHOLE_DOCUMENT ? body.outerHTML : body.innerHTML;
      if (WHOLE_DOCUMENT && ALLOWED_TAGS["!doctype"] && body.ownerDocument && body.ownerDocument.doctype && body.ownerDocument.doctype.name && regExpTest(DOCTYPE_NAME, body.ownerDocument.doctype.name))
        serializedHTML = "<!DOCTYPE " + body.ownerDocument.doctype.name + `>
` + serializedHTML;
      return _signOutput(serializedHTML);
    };
    DOMPurify2.sanitize = function(dirty) {
      let cfg = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      const outerConfig = ACTIVE_CONFIG;
      const outerTags = ALLOWED_TAGS;
      const outerAttr = ALLOWED_ATTR;
      const outerRemoved = DOMPurify2.removed;
      const outerShadowRoots = SANITIZED_SHADOW_ROOTS;
      ACTIVE_CONFIG = null;
      try {
        return _sanitize(dirty, cfg);
      } finally {
        ACTIVE_CONFIG = outerConfig;
        SANITIZED_SHADOW_ROOTS = outerShadowRoots;
        if (outerConfig) {
          if (!SET_CONFIG)
            _parseConfig(outerConfig);
          ALLOWED_TAGS = outerTags;
          ALLOWED_ATTR = outerAttr;
          DOMPurify2.removed = outerRemoved;
        }
      }
    };
    DOMPurify2.setConfig = function() {
      let cfg = arguments.length > 0 && arguments[0] !== undefined ? arguments[0] : {};
      _parseConfig(cfg);
      SET_CONFIG = true;
      SET_CONFIG_ALLOWED_TAGS = ALLOWED_TAGS;
      SET_CONFIG_ALLOWED_ATTR = ALLOWED_ATTR;
    };
    DOMPurify2.clearConfig = function() {
      CONFIG = null;
      SET_CONFIG = false;
      SET_CONFIG_ALLOWED_TAGS = null;
      SET_CONFIG_ALLOWED_ATTR = null;
      trustedTypesPolicy = defaultTrustedTypesPolicy;
      emptyHTML = "";
    };
    DOMPurify2.isValidAttribute = function(tag, attr, value) {
      if (!CONFIG)
        _parseConfig({});
      const lcTag = transformCaseFunc(tag);
      const lcName = transformCaseFunc(attr);
      if (typeof value === "string" && (_isUnsafeAttributeValue(attr, value) || !ALLOW_SELF_CLOSE_IN_ATTR && regExpTest(SELF_CLOSING_TAG, value)))
        return false;
      return _isValidAttribute(lcTag, lcName, value);
    };
    DOMPurify2.addHook = function(entryPoint, hookFunction) {
      if (typeof hookFunction !== "function")
        return;
      if (!objectHasOwnProperty(hooks, entryPoint))
        return;
      arrayPush(hooks[entryPoint], hookFunction);
    };
    DOMPurify2.removeHook = function(entryPoint, hookFunction) {
      if (!objectHasOwnProperty(hooks, entryPoint))
        return;
      if (hookFunction !== undefined) {
        const index = arrayLastIndexOf(hooks[entryPoint], hookFunction);
        return index === -1 ? undefined : arraySplice(hooks[entryPoint], index, 1)[0];
      }
      return arrayPop(hooks[entryPoint]);
    };
    DOMPurify2.removeHooks = function(entryPoint) {
      if (!objectHasOwnProperty(hooks, entryPoint))
        return;
      hooks[entryPoint] = [];
    };
    DOMPurify2.removeAllHooks = function() {
      hooks = _createHooksMap();
    };
    return DOMPurify2;
  }
  var purify_default = createDOMPurify();

  // src/sanitize.js
  var ALLOWED_TAGS = ["p", "br", "b", "strong", "i", "em", "ul", "ol", "li", "blockquote", "a", "span"];
  var ALLOWED_ATTRIBUTES = [
    "href",
    "target",
    "rel",
    "title",
    "data-rt-mention",
    "data-id",
    "contenteditable"
  ];
  var MENTION_ATTRIBUTES = ["data-rt-mention", "data-id", "contenteditable"];
  var CONTAINERS = "div, section, article, header, footer, main, aside, nav, address, figure, figcaption, center, details, " + "summary, dl, dt, dd, table, thead, tbody, tfoot, tr, h1, h2, h3, h4, h5, h6, pre";
  var BLOCKS = "p, ul, ol, li, blockquote";
  function normalizeMarkup(root) {
    const doc = root.ownerDocument;
    for (const br of root.querySelectorAll("br.Apple-interchange-newline"))
      br.remove();
    convertWordLists(root);
    applyInlineStyles(root);
    for (const cell of [...root.querySelectorAll("td, th")]) {
      if (cell.nextElementSibling)
        cell.append(" ");
      cell.replaceWith(...cell.childNodes);
    }
    for (const element of [...root.querySelectorAll(CONTAINERS)].reverse()) {
      if (element.localName === "pre")
        preserveLineBreaks(element);
      if (element.querySelector(BLOCKS)) {
        element.replaceWith(...element.childNodes);
        continue;
      }
      const paragraph = doc.createElement("p");
      if (/^h[1-6]$/.test(element.localName) && !element.querySelector("b, strong")) {
        const bold = doc.createElement("b");
        bold.append(...element.childNodes);
        paragraph.append(bold);
      } else {
        paragraph.append(...element.childNodes);
      }
      element.replaceWith(paragraph);
    }
    for (const item of root.querySelectorAll("li")) {
      const blocks = [...item.children].filter((child) => child.matches(BLOCKS));
      if (blocks.length === 1 && blocks[0].localName === "p")
        blocks[0].replaceWith(...blocks[0].childNodes);
    }
    for (const rule of root.querySelectorAll("hr"))
      rule.replaceWith(doc.createElement("br"));
    normalizeLists(root);
    wrapLooseInline(root);
  }
  function normalizeLists(root) {
    const doc = root.ownerDocument;
    for (const item of [...root.querySelectorAll("li")]) {
      if (item.parentElement?.matches("ul, ol"))
        continue;
      const previous = item.previousSibling;
      const list = previous?.nodeType === 1 && previous.matches("ul") ? previous : doc.createElement("ul");
      if (!list.parentNode)
        item.before(list);
      list.appendChild(item);
    }
    for (const list of root.querySelectorAll("ul, ol")) {
      let item = null;
      for (const node of [...list.childNodes]) {
        if (node.nodeName === "LI") {
          item = null;
        } else {
          if (!item) {
            if (node.nodeType === 3 && !node.textContent?.trim()) {
              node.remove();
              continue;
            }
            item = doc.createElement("li");
            node.before(item);
          }
          item.append(node);
        }
      }
    }
  }
  function wrapLooseInline(root) {
    const doc = root.ownerDocument;
    const nodes = [...root.childNodes];
    if (!nodes.some((node) => node.nodeName === "BR" || isBlock(node)))
      return;
    let paragraph = null;
    for (const node of nodes) {
      if (node.nodeName === "BR" || isBlock(node)) {
        if (node.nodeName === "BR")
          node.remove();
        paragraph = null;
        continue;
      }
      if (!paragraph) {
        if (node.nodeType === 3 && !node.textContent?.trim())
          continue;
        paragraph = doc.createElement("p");
        node.before(paragraph);
      }
      paragraph.append(node);
    }
  }
  function isBlock(node) {
    return node.nodeType === 1 && node.matches(BLOCKS);
  }
  function applyInlineStyles(root) {
    for (const element of [...root.querySelectorAll("[style]")]) {
      if (!element.style || element.hasAttribute("data-rt-mention"))
        continue;
      const { fontWeight, fontStyle } = element.style;
      const weight = { bold: 700, bolder: 700, normal: 400, lighter: 400 }[fontWeight] ?? Number.parseInt(fontWeight, 10);
      const name = element.localName;
      const boldTag = name === "b" || name === "strong";
      const italicTag = name === "i" || name === "em";
      const wraps = !element.matches("ul, ol, table, thead, tbody, tfoot, tr") && !element.querySelector(BLOCKS);
      if (wraps && weight >= 600 && !boldTag && !element.closest("b, strong"))
        wrapChildren(element, "b");
      if (wraps && /italic|oblique/.test(fontStyle) && !italicTag && !element.closest("i, em")) {
        wrapChildren(element, "i");
      }
      if (boldTag && weight < 600 || italicTag && fontStyle === "normal")
        element.replaceWith(...element.childNodes);
    }
  }
  function convertWordLists(root) {
    const doc = root.ownerDocument;
    let list = null;
    for (const item of [...root.querySelectorAll("p")]) {
      if (!/mso-list:\s*l\d/i.test(item.getAttribute("style") ?? ""))
        continue;
      const marker = item.querySelector('[style*="mso-list:ignore" i]');
      const tag = /^\s*\w{1,4}[.)]/.test(marker?.textContent ?? "") ? "ol" : "ul";
      marker?.remove();
      if (!list || item.previousElementSibling !== list || list.localName !== tag) {
        list = doc.createElement(tag);
        item.before(list);
      }
      const entry = doc.createElement("li");
      entry.append(...item.childNodes);
      list.append(entry);
      item.remove();
    }
  }
  function preserveLineBreaks(element) {
    const doc = element.ownerDocument;
    const walker = doc.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    const texts = [];
    for (let node = walker.nextNode();node; node = walker.nextNode())
      texts.push(node);
    for (const text of texts) {
      const lines = text.data.replace(/\n$/, "").split(`
`);
      if (lines.length < 2)
        continue;
      text.replaceWith(...lines.flatMap((line, index) => index ? [doc.createElement("br"), line] : [line]));
    }
  }
  function wrapChildren(element, tag) {
    const wrapper = element.ownerDocument.createElement(tag);
    wrapper.append(...element.childNodes);
    element.append(wrapper);
  }
  function sanitizeToDOMFragment(html, editor) {
    const doc = editor.getRoot().ownerDocument;
    const loose = purify_default.sanitize(html, {
      ADD_ATTR: ["target", "rel"],
      ADD_URI_SAFE_ATTR: ["target"],
      RETURN_DOM: true
    });
    normalizeMarkup(loose);
    const sanitized = purify_default.sanitize(loose.innerHTML, {
      ALLOWED_TAGS,
      ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
      ADD_URI_SAFE_ATTR: ["target"],
      ALLOW_DATA_ATTR: false,
      RETURN_DOM_FRAGMENT: true
    });
    const fragment = sanitized.ownerDocument === doc ? sanitized : doc.importNode(sanitized, true);
    for (const span of [...fragment.querySelectorAll("span")]) {
      const id = span.getAttribute("data-id")?.trim() ?? "";
      const type = span.getAttribute("data-rt-mention")?.trim() ?? "";
      const label = span.textContent?.trim() ?? "";
      if (!span.hasAttribute("data-rt-mention") || !id || !type || !label) {
        span.replaceWith(...span.childNodes);
        continue;
      }
      for (const attr of [...span.attributes]) {
        if (!MENTION_ATTRIBUTES.includes(attr.name))
          span.removeAttribute(attr.name);
      }
      span.setAttribute("data-rt-mention", type);
      span.setAttribute("data-id", id);
      span.setAttribute("contenteditable", "false");
      span.textContent = label;
    }
    for (const element of fragment.querySelectorAll("[data-rt-mention], [data-id], [contenteditable]")) {
      if (element.localName === "span" && element.hasAttribute("data-rt-mention"))
        continue;
      for (const name of MENTION_ATTRIBUTES)
        element.removeAttribute(name);
    }
    for (const link of [...fragment.querySelectorAll("a")]) {
      if (!isSafeHref(link.getAttribute("href") ?? "")) {
        link.replaceWith(...link.childNodes);
        continue;
      }
      const target = normalizeLinkTarget(link.getAttribute("target"));
      if (target)
        link.setAttribute("target", target);
      else
        link.removeAttribute("target");
      const rel = normalizeLinkRel(link.getAttribute("rel"), target);
      if (rel)
        link.setAttribute("rel", rel);
      else
        link.removeAttribute("rel");
    }
    for (const element of fragment.querySelectorAll("[target], [rel]")) {
      if (element.localName !== "a") {
        element.removeAttribute("target");
        element.removeAttribute("rel");
      }
    }
    return fragment;
  }

  // src/rich-text.js
  class LinkDetectionRegExp extends RegExp {
    exec(text) {
      const match = super.exec(text);
      if (!match?.[2])
        return match;
      const prefixLength = match[0].length - match[2].length;
      if (!prefixLength)
        return match;
      match[0] = match[0].slice(prefixLength);
      match.index += prefixLength;
      return match;
    }
  }
  var BUTTONS = {
    bold: { label: "Bold", icon: "bold", toggle: "B" },
    italic: { label: "Italic", icon: "italic", toggle: "I" },
    "bullet-list": { label: "Bulleted list", icon: "list", toggle: "UL" },
    "ordered-list": { label: "Numbered list", icon: "list-numbers", toggle: "OL" },
    link: { label: "Link", icon: "link", toggle: "A" },
    blockquote: { label: "Quote", icon: "quote", toggle: "BLOCKQUOTE" },
    undo: { label: "Undo", icon: "arrow-back-up" },
    redo: { label: "Redo", icon: "arrow-forward-up" },
    ai: { label: "Writing assistant", icon: "sparkles" }
  };
  var NAVIGATION_KEYS = new Set([
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
    "ArrowUp",
    "End",
    "Home",
    "PageDown",
    "PageUp",
    "Escape",
    "Tab",
    "Shift",
    "Control",
    "Alt",
    "Meta",
    "CapsLock"
  ]);
  var INVISIBLE_TEXT = /^[​﻿]*$/;
  var BLOCK_BOUNDARY = /^(?:ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|BR|DD|DIV|DL|DT|FIGURE|FOOTER|H[1-6]|HEADER|HR|LI|OL|P|PRE|SECTION|UL)$/;
  var uid3 = 0;

  class RichText {
    #assistant = null;
    constructor(source, options = {}) {
      if (!(source instanceof HTMLTextAreaElement)) {
        throw new TypeError("RichText requires a textarea source.");
      }
      this.source = source;
      this.options = {
        toolbar: normalizeToolbar(options.toolbar),
        buttons: options.buttons ?? {},
        toolbarLabel: options.toolbarLabel ?? "Formatting",
        suggestionsLabel: options.suggestionsLabel ?? "Suggestions",
        suggestions: options.suggestions ?? [],
        requestLink: options.requestLink ?? defaultLinkRequest,
        linkLabels: options.linkLabels ?? {},
        renderLinkPicker: options.renderLinkPicker ?? null,
        writingAssistantLabels: options.writingAssistantLabels ?? {}
      };
      this._controller = new AbortController;
      this._contextController = null;
      this._fieldsetObserver = null;
      this._form = null;
      this._linkRequest = 0;
      this._linkRequestController = null;
      this._resetTimer = undefined;
      this._resetPending = false;
      this._disposed = false;
      this._sourceWasHidden = source.hasAttribute("hidden");
      this._generatedLabelIds = [];
      this._dispatchingSource = false;
      this._settingEditor = false;
      this._focusValue = source.value;
      this._focusSession = false;
      this._canUndo = false;
      this._canRedo = false;
      this._composing = false;
      this._suggestionAbort = null;
      this._suggestionKey = null;
      this._suggestionContext = null;
      this._suggestionItems = [];
      this._suggestionProvider = null;
      this._activeSuggestion = 0;
      this._stopSuggestionAutoUpdate = null;
      this.linkPanel = null;
      this.shell = source.ownerDocument.createElement("div");
      this.shell.className = "rt-shell";
      this.toolbar = source.ownerDocument.createElement("div");
      this.toolbar.className = "rt-toolbar";
      this.toolbar.setAttribute("role", "toolbar");
      this.toolbar.setAttribute("aria-label", this.options.toolbarLabel);
      this.surface = source.ownerDocument.createElement("div");
      this.surface.className = "rt-editor";
      this.surface.setAttribute("role", "textbox");
      this.surface.setAttribute("aria-multiline", "true");
      this.shell.append(this.toolbar, this.surface);
      source.after(this.shell);
      source.hidden = true;
      this._buildToolbar();
      this._copyAccessibility();
      this.squire = new ni(this.surface, { blockTag: "P", sanitizeToDOMFragment });
      this._restrictShortcuts();
      this._restrictLinkDetection();
      this.suggestionPopup = this._createSuggestionPopup();
      this._bind();
      this._setEditorHTML(source.value);
      this._syncEditableState();
      this.#setupWritingAssistant();
    }
    get value() {
      return this.source.value;
    }
    get disabled() {
      return this.source.disabled || this.source.matches(":disabled");
    }
    get editable() {
      return !this.disabled && !this.source.readOnly;
    }
    focus() {
      if (this._disposed)
        return;
      this.squire.focus();
    }
    refresh() {
      if (this._disposed)
        return this;
      this._bindContext();
      this._copyAccessibility();
      this._syncEditableState();
      return this;
    }
    sync() {
      if (this._disposed)
        return this;
      this._setEditorHTML(this.source.value);
      this._syncEditableState();
      return this;
    }
    setHTML(html) {
      if (!this._disposed)
        this._setEditorHTML(html);
      return this;
    }
    getHTML() {
      return this.source.value;
    }
    getMentions() {
      const mentions = [];
      for (const element of this.surface.querySelectorAll("[data-rt-mention]")) {
        const mention = mentionFromElement(element);
        if (mention)
          mentions.push(mention);
      }
      return mentions;
    }
    insertMention(mention) {
      if (this._disposed || !this.editable)
        return this;
      const range = this.squire.getSelection();
      this._insertMention(mention, range);
      return this;
    }
    dispose() {
      if (this._disposed)
        return;
      this._finishFocusSession();
      this._disposed = true;
      clearTimeout(this._resetTimer);
      this._suggestionAbort?.abort();
      this._stopSuggestionAutoUpdate?.();
      this.#assistant?.dispose();
      this._cancelLinkRequest();
      this.linkPanel?.destroy();
      this._controller.abort();
      this._contextController?.abort();
      this._sourceObserver?.disconnect();
      this._fieldsetObserver?.disconnect();
      this.squire.destroy();
      this.suggestionPopup.remove();
      this.shell.remove();
      for (const { label, id } of this._generatedLabelIds) {
        if (label.id === id)
          label.removeAttribute("id");
      }
      this._generatedLabelIds = [];
      if (this._sourceWasHidden)
        this.source.setAttribute("hidden", "");
      else
        this.source.removeAttribute("hidden");
    }
    _bind() {
      const signal = this._controller.signal;
      for (const type of ["input", "pathChange", "cursor", "select", "undoStateChange", "pasteImage"]) {
        this.squire.addEventListener(type, this);
      }
      for (const type of ["keydown", "beforeinput", "cut", "paste", "drop"]) {
        this.shell.addEventListener(type, this, { capture: true, signal });
      }
      for (const type of ["mousedown", "click", "focusin", "focusout", "compositionstart", "compositionend"]) {
        this.shell.addEventListener(type, this, { signal });
      }
      for (const type of ["input", "change", "invalid"]) {
        this.source.addEventListener(type, this, { signal });
      }
      this.source.ownerDocument.addEventListener("pointerdown", this, { capture: true, signal });
      this._sourceObserver = new MutationObserver(() => {
        if (this._disposed)
          return;
        this._syncEditableState();
        this._copyAccessibility();
      });
      this._sourceObserver.observe(this.source, {
        attributes: true,
        attributeFilter: [
          "disabled",
          "readonly",
          "required",
          "aria-invalid",
          "aria-describedby",
          "aria-label",
          "aria-labelledby",
          "placeholder",
          "spellcheck",
          "autocapitalize"
        ]
      });
      this._bindContext();
    }
    _bindContext() {
      this._contextController?.abort();
      this._contextController = new AbortController;
      const signal = this._contextController.signal;
      this._form = this.source.form;
      this._form?.addEventListener("reset", this, { signal });
      for (const label of this.source.labels ?? []) {
        label.addEventListener("click", this, { signal });
      }
      this._fieldsetObserver?.disconnect();
      this._fieldsetObserver = new MutationObserver(() => {
        if (!this._disposed)
          this._syncEditableState();
      });
      for (let fieldset = this.source.parentElement?.closest("fieldset");fieldset; ) {
        this._fieldsetObserver.observe(fieldset, { attributes: true, attributeFilter: ["disabled"] });
        fieldset = fieldset.parentElement?.closest("fieldset");
      }
    }
    handleEvent(event) {
      if (this._disposed)
        return;
      const current = event.currentTarget;
      if (!current)
        this._onSquireEvent(event);
      else if (current === this.shell)
        this._onShellEvent(event);
      else if (current === this.source)
        this._onSourceEvent(event);
      else if (current === this._form)
        this._onFormReset(event);
      else if (current === this.source.ownerDocument)
        this._onDocumentPointerdown(event);
      else if (current instanceof HTMLLabelElement)
        this._onLabelClick(event);
    }
    _onSquireEvent(event) {
      if (this._settingEditor)
        return;
      switch (event.type) {
        case "input": {
          if (this._linkRequestController)
            this._cancelLinkRequest();
          const before = this.source.value;
          this._syncFromEditor(true);
          if (this.source.value !== before)
            this.#assistant?.invalidate();
          if (!this._composing)
            this._updateSuggestion();
          break;
        }
        case "pathChange":
          this._updateToolbarState();
          break;
        case "cursor":
          this._updateToolbarState();
          if (!this._composing)
            this._updateSuggestion();
          break;
        case "select":
          this._updateToolbarState();
          this._closeSuggestions();
          break;
        case "undoStateChange": {
          const detail = event.detail;
          this._canUndo = Boolean(detail?.canUndo);
          this._canRedo = Boolean(detail?.canRedo);
          this._updateToolbarState();
          break;
        }
        case "pasteImage":
          event.preventDefault();
          break;
      }
    }
    _onShellEvent(event) {
      const target = event.target instanceof Node ? event.target : null;
      const inSurface = Boolean(target && (target === this.surface || this.surface.contains(target)));
      const inToolbar = Boolean(target && this.toolbar.contains(target));
      if (inSurface && !this.editable && ["beforeinput", "cut", "paste", "drop"].includes(event.type)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      switch (event.type) {
        case "keydown":
          if (inSurface)
            this._onEditorKeydown(event);
          else if (inToolbar)
            this._onToolbarKeydown(event);
          break;
        case "cut":
          if (inSurface)
            this._selectWholeMentions();
          break;
        case "paste":
        case "drop":
          if (!inSurface || this._handOverFiles(event))
            break;
          this._selectWholeMentions();
          if (event.type === "paste")
            this._pasteLinkOverSelection(event);
          break;
        case "mousedown":
          if (inToolbar && target instanceof Element && target.closest("button"))
            event.preventDefault();
          break;
        case "click":
          if (inToolbar)
            this._onToolbarClick(event);
          break;
        case "compositionstart":
          this._composing = true;
          this._closeSuggestions();
          break;
        case "compositionend":
          this._composing = false;
          queueMicrotask(() => {
            if (!this._disposed)
              this._updateSuggestion();
          });
          break;
        case "focusin": {
          const previous = event.relatedTarget;
          if (!(previous instanceof Node) || !this.shell.contains(previous)) {
            this._focusValue = this.source.value;
            this._focusSession = true;
          }
          if (inToolbar)
            this._rememberToolbarButton(target);
          if (!inSurface)
            this._closeSuggestions();
          break;
        }
        case "focusout":
          queueMicrotask(() => {
            if (this._disposed)
              return;
            const active = this.source.ownerDocument.activeElement;
            if (active && this.shell.contains(active))
              return;
            this._closeSuggestions();
            this._finishFocusSession();
          });
          break;
      }
    }
    _finishFocusSession() {
      if (!this._focusSession)
        return;
      this._focusSession = false;
      if (this.source.value !== this._focusValue)
        this._dispatchSource("change");
    }
    _onSourceEvent(event) {
      if (event.type !== "invalid") {
        if (!this._dispatchingSource)
          this.sync();
        return;
      }
      event.preventDefault();
      if (firstInvalidControl(this.source) === this.source)
        this.focus();
      this.source.dispatchEvent(new CustomEvent("richtext:invalid", { bubbles: true, detail: { richText: this } }));
    }
    _onFormReset(event) {
      clearTimeout(this._resetTimer);
      this._resetPending = true;
      this._resetTimer = setTimeout(() => {
        this._resetPending = false;
        if (event.defaultPrevented) {
          this._syncFromEditor(true);
          return;
        }
        this.sync();
        this._focusValue = this.source.value;
      });
    }
    _onLabelClick(event) {
      if (event.defaultPrevented || !this.editable)
        return;
      if (event.target instanceof Node && this.shell.contains(event.target))
        return;
      queueMicrotask(() => this.focus());
    }
    _onDocumentPointerdown(event) {
      const target = event.target;
      if (!(target instanceof Node))
        return;
      if (this.suggestionPopup.contains(target)) {
        const element = target instanceof Element ? target : target.parentElement;
        const option = element?.closest("[role=option]");
        if (!(option instanceof HTMLElement))
          return;
        event.preventDefault();
        const index = Number(option.dataset.index);
        if (Number.isInteger(index))
          this._selectSuggestion(index);
      } else if (!this.shell.contains(target)) {
        this._closeSuggestions();
      }
    }
    _buildToolbar() {
      const doc = this.source.ownerDocument;
      const active = doc.activeElement;
      const activeCommand = active instanceof HTMLButtonElement && this.toolbar.contains(active) ? active.dataset.command : null;
      const focusSession = this._focusSession;
      const focusValue = this._focusValue;
      const anchoredPanels = [];
      if (this.linkPanel?.panel.isOpen)
        anchoredPanels.push([this.linkPanel.panel, "link"]);
      this.toolbar.replaceChildren();
      const sections = toolbarSections(this.options.toolbar);
      for (const commands of sections.start) {
        const group = this._buildToolbarGroup(commands);
        if (group)
          this.toolbar.append(group);
      }
      if (sections.end.length) {
        const endSection = doc.createElement("div");
        endSection.className = "rt-end";
        for (const commands of sections.end) {
          const group = this._buildToolbarGroup(commands);
          if (group)
            endSection.append(group);
        }
        if (endSection.children.length)
          this.toolbar.append(endSection);
      }
      this.toolbar.hidden = !this.toolbar.children.length;
      if (this.squire)
        this._updateToolbarState();
      else
        this._syncToolbarTabStops();
      for (const [panel, command] of anchoredPanels) {
        const anchor = [...this.toolbar.querySelectorAll("button[data-command]")].find((button) => button instanceof HTMLButtonElement && button.dataset.command === command && !button.disabled);
        if (anchor instanceof HTMLButtonElement)
          panel.reanchor(anchor);
        else
          panel.close("rebuild", false);
      }
      const aiAnchor = [...this.toolbar.querySelectorAll("button[data-command]")].find((button) => button instanceof HTMLButtonElement && button.dataset.command === "ai" && !button.disabled);
      this.#assistant?.reanchor(aiAnchor instanceof HTMLButtonElement ? aiAnchor : null);
      if (!activeCommand)
        return;
      const replacement = [...this.toolbar.querySelectorAll("button[data-command]")].find((button) => button instanceof HTMLButtonElement && button.dataset.command === activeCommand && !button.disabled);
      const fallback = replacement instanceof HTMLButtonElement ? replacement : this._enabledToolbarButtons()[0] ?? null;
      if (fallback) {
        fallback.focus();
        this._syncToolbarTabStops(fallback);
        if (focusSession) {
          this._focusSession = true;
          this._focusValue = focusValue;
        }
      } else {
        this.squire?.focus();
      }
    }
    _buildToolbarGroup(commands) {
      const doc = this.source.ownerDocument;
      const group = doc.createElement("div");
      group.className = "rt-group";
      group.setAttribute("role", "group");
      for (const command of commands) {
        if (command === "ai" && !this.#assistant?.visible)
          continue;
        const config = BUTTONS[command];
        if (!config)
          continue;
        const override = this.options.buttons[command] ?? {};
        const label = override.label ?? config.label;
        const button = doc.createElement("button");
        button.type = "button";
        button.className = "rt-button";
        button.dataset.command = command;
        button.setAttribute("aria-label", label);
        button.title = label;
        const contentWrapper = doc.createElement("span");
        contentWrapper.className = "rt-button-content";
        const content = typeof override.content === "function" ? override.content() : override.content;
        if (content instanceof Node)
          contentWrapper.append(content);
        else if (content != null)
          contentWrapper.textContent = content;
        else
          contentWrapper.append(createToolbarIcon(doc, config.icon));
        button.append(contentWrapper);
        if (config.toggle)
          button.setAttribute("aria-pressed", "false");
        if (command === "ai") {
          button.setAttribute("aria-haspopup", this.#assistant?.popupType ?? "menu");
          button.setAttribute("aria-expanded", "false");
        }
        group.append(button);
      }
      return group.children.length ? group : null;
    }
    async #setupWritingAssistant() {
      if (!this.options.toolbar.includes("ai"))
        return;
      try {
        await Promise.resolve().then(() => init_writing_assistant());
        if (this._disposed)
          return;
        this.#assistant = new WritingAssistant({
          shell: this.shell,
          toolbar: this.toolbar,
          surface: this.surface,
          source: this.source,
          editable: () => this.editable,
          getHTML: () => this.source.value,
          sanitizeHTML: (html) => this.#sanitizeHTML(html),
          replaceHTML: (html) => this.#replaceDocumentHTML(html),
          focusEditor: () => this.squire.focus(),
          closeTransientUI: () => {
            this._cancelLinkRequest();
            this._closeSuggestions();
          },
          reportError: (action, error) => {
            this.source.dispatchEvent(new CustomEvent("richtext:assistanterror", { bubbles: true, detail: { action, error } }));
          },
          rebuildToolbar: () => {
            if (!this._disposed)
              this._buildToolbar();
          },
          updateToolbar: () => {
            if (!this._disposed)
              this._updateToolbarState();
          }
        }, this.options.writingAssistantLabels);
      } catch {}
    }
    #sanitizeHTML(html) {
      const container = this.source.ownerDocument.createElement("div");
      container.append(sanitizeToDOMFragment(html, this.squire));
      return container.innerHTML;
    }
    #replaceDocumentHTML(html) {
      if (!this.editable)
        return;
      const range = this.source.ownerDocument.createRange();
      range.selectNodeContents(this.surface);
      this.squire.setSelection(range);
      if (this.surface.querySelector("blockquote"))
        this.squire.removeQuote();
      range.selectNodeContents(this.surface);
      this.squire.setSelection(range);
      this.squire.insertHTML(html);
      this.squire.focus();
    }
    _enabledToolbarButtons() {
      return [...this.toolbar.querySelectorAll("button:not(:disabled)")].filter((button) => button instanceof HTMLButtonElement);
    }
    _syncToolbarTabStops(preferred = null) {
      const buttons = this._enabledToolbarButtons();
      const current = buttons.find((button) => button.tabIndex === 0) ?? null;
      const target = preferred && buttons.includes(preferred) ? preferred : current ?? buttons[0] ?? null;
      for (const button of buttons)
        button.tabIndex = button === target ? 0 : -1;
    }
    _rememberToolbarButton(target) {
      if (target instanceof HTMLButtonElement && this.toolbar.contains(target)) {
        this._syncToolbarTabStops(target);
      }
    }
    _onToolbarKeydown(event) {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
        return;
      const buttons = this._enabledToolbarButtons();
      const current = event.target;
      if (!(current instanceof HTMLButtonElement) || !buttons.includes(current))
        return;
      let index = buttons.indexOf(current);
      if (event.key === "Home")
        index = 0;
      else if (event.key === "End")
        index = buttons.length - 1;
      else {
        const rtl = getComputedStyle(this.toolbar).direction === "rtl";
        const delta = event.key === "ArrowRight" ? rtl ? -1 : 1 : rtl ? 1 : -1;
        index = (index + delta + buttons.length) % buttons.length;
      }
      event.preventDefault();
      this._syncToolbarTabStops(buttons[index]);
      buttons[index].focus();
    }
    async _onToolbarClick(event) {
      const button = event.target instanceof Element ? event.target.closest("button[data-command]") : null;
      if (!(button instanceof HTMLButtonElement) || button.disabled || !this.editable)
        return;
      const command = button.dataset.command ?? "";
      await this._executeCommand(command);
      if (!this._disposed)
        this._updateToolbarState();
    }
    async _executeCommand(command) {
      const editor = this.squire;
      switch (command) {
        case "bold":
          editor.hasFormat("B") ? editor.removeBold() : editor.bold();
          break;
        case "italic":
          editor.hasFormat("I") ? editor.removeItalic() : editor.italic();
          break;
        case "bullet-list":
          editor.hasFormat("UL") ? editor.removeList() : editor.makeUnorderedList();
          break;
        case "ordered-list":
          editor.hasFormat("OL") ? editor.removeList() : editor.makeOrderedList();
          break;
        case "blockquote":
          editor.hasFormat("BLOCKQUOTE") ? editor.removeQuote() : editor.increaseQuoteLevel();
          break;
        case "link":
          if (this.linkPanel?.isOpen) {
            this._cancelLinkRequest();
            editor.focus();
          } else
            await this._toggleLink();
          return;
        case "undo":
          editor.undo();
          break;
        case "redo":
          editor.redo();
          break;
        case "ai":
          this.#assistant?.toggle();
          return;
        default:
          return;
      }
      editor.focus();
    }
    _cancelLinkRequest() {
      this._linkRequest += 1;
      this._linkRequestController?.abort();
      this._linkRequestController = null;
      this.linkPanel?.cancel();
    }
    _ensureLinkPanel() {
      if (!this.linkPanel) {
        this.linkPanel = new LinkPanel(this.shell, {
          labels: this.options.linkLabels,
          renderPicker: this.options.renderLinkPicker,
          reportError: (error) => {
            this.source.dispatchEvent(new CustomEvent("richtext:linkerror", { bubbles: true, detail: { error } }));
          }
        });
      }
    }
    _requestLinkWithPanel(context) {
      const button = this.toolbar.querySelector('[data-command="link"]');
      if (!(button instanceof HTMLButtonElement))
        return Promise.resolve(null);
      this.#assistant?.closeOverlays();
      this._closeSuggestions();
      this._ensureLinkPanel();
      return this.linkPanel.request(button, {
        href: context.href,
        text: context.text,
        target: context.target,
        canRemove: context.canRemove
      });
    }
    async _toggleLink() {
      const editor = this.squire;
      this._selectWholeMentions();
      const range = editor.getSelection().cloneRange();
      const { startContainer, endContainer } = range;
      const node = startContainer instanceof Element ? startContainer : startContainer.parentElement;
      const link = node?.closest("a") ?? null;
      const editedLink = editedLinkForRange(range);
      const href = editedLink?.getAttribute("href") ?? "";
      const target = normalizeLinkTarget(editedLink?.getAttribute("target"));
      const text = editedLink ? editedLink.textContent ?? "" : editor.getSelectedText();
      const fingerprint = linkTargetFingerprint(range, editedLink);
      this._linkRequestController?.abort();
      const controller = new AbortController;
      this._linkRequestController = controller;
      const request = ++this._linkRequest;
      this.linkPanel?.cancel();
      let answer;
      try {
        answer = await this.options.requestLink({
          href,
          text,
          target: target || "_self",
          canRemove: Boolean(editedLink),
          signal: controller.signal,
          richText: this
        });
      } catch (error) {
        if (!this._disposed && request === this._linkRequest && this.editable) {
          this.source.dispatchEvent(new CustomEvent("richtext:linkerror", { bubbles: true, detail: { error } }));
        }
        return;
      } finally {
        if (this._linkRequestController === controller)
          this._linkRequestController = null;
      }
      let next;
      try {
        next = normalizeLinkAnswer(answer);
      } catch (error) {
        if (!this._disposed && request === this._linkRequest && this.editable) {
          this.source.dispatchEvent(new CustomEvent("richtext:linkerror", { bubbles: true, detail: { error } }));
        }
        return;
      }
      if (next == null || this._disposed || request !== this._linkRequest || !this.editable)
        return;
      if (range.startContainer !== startContainer || range.endContainer !== endContainer)
        return;
      if (!this.surface.contains(startContainer) || !this.surface.contains(endContainer))
        return;
      if (link && (!link.isConnected || !this.surface.contains(link)))
        return;
      if (linkTargetFingerprint(range, editedLink) !== fingerprint)
        return;
      editor.focus();
      editor.setSelection(range);
      const value = next.href;
      if (value && !isSafeHref(value)) {
        this.source.dispatchEvent(new CustomEvent("richtext:linkerror", {
          bubbles: true,
          detail: { href: value }
        }));
        return;
      }
      if (!value) {
        if (editedLink && range.collapsed) {
          const whole = this.source.ownerDocument.createRange();
          whole.selectNodeContents(editedLink);
          editor.setSelection(whole);
        }
        editor.removeLink();
        return;
      }
      if (!editedLink && selectionIncludesMention(range)) {
        this.source.dispatchEvent(new CustomEvent("richtext:linkerror", {
          bubbles: true,
          detail: { reason: "mention", href: value }
        }));
        return;
      }
      applyLinkEdit(editor, next, range, this.surface, editedLink);
    }
    _updateToolbarState() {
      const buttons = this.toolbar.querySelectorAll("button[data-command]");
      for (const button of buttons) {
        const command = button.dataset.command ?? "";
        const config = BUTTONS[command];
        if (config?.toggle)
          button.setAttribute("aria-pressed", String(this.squire.hasFormat(config.toggle)));
        if (command === "undo")
          button.disabled = !this._canUndo || !this.editable;
        else if (command === "redo")
          button.disabled = !this._canRedo || !this.editable;
        else if (command === "ai") {
          const assistantBusy = Boolean(this.#assistant?.busy);
          button.disabled = !this.editable || assistantBusy;
          button.classList.toggle("rt-loading", assistantBusy);
          if (assistantBusy)
            button.setAttribute("aria-busy", "true");
          else
            button.removeAttribute("aria-busy");
        } else
          button.disabled = !this.editable;
      }
      this._syncToolbarTabStops();
    }
    _setEditorHTML(html) {
      clearTimeout(this._resetTimer);
      this._resetPending = false;
      this._cancelLinkRequest();
      this.#assistant?.reset();
      this._closeSuggestions();
      this._settingEditor = true;
      try {
        this.squire.modifyDocument(() => this.squire.setHTML(String(html ?? "")));
        this._syncFromEditor(false);
        this._canUndo = this._canRedo = false;
        this._updateToolbarState();
      } finally {
        this._settingEditor = false;
      }
    }
    _syncFromEditor(dispatchInput) {
      if (this._disposed || this._resetPending)
        return;
      const html = isEditorEmpty(this.surface) ? "" : this._serialize();
      const changed = this.source.value !== html;
      this.source.value = html;
      this._setSurfaceAttributes({ "data-empty": String(!html) });
      if (changed && dispatchInput)
        this._dispatchSource("input");
    }
    _serialize() {
      const html = this.squire.getHTML();
      if (!html.includes("style=") && !html.includes("<div"))
        return html;
      const template = this.source.ownerDocument.createElement("template");
      template.innerHTML = html;
      const content = template.content;
      for (const element of content.querySelectorAll("[style]"))
        element.removeAttribute("style");
      for (const div of [...content.querySelectorAll("div")].reverse()) {
        const paragraph = this.source.ownerDocument.createElement("p");
        paragraph.append(...div.childNodes);
        div.replaceWith(paragraph);
      }
      return template.innerHTML;
    }
    _dispatchSource(type) {
      this._dispatchingSource = true;
      try {
        this.source.dispatchEvent(new Event(type, { bubbles: true }));
      } finally {
        this._dispatchingSource = false;
      }
    }
    _copyAccessibility() {
      const source = this.source;
      const labelledBy = source.getAttribute("aria-labelledby")?.split(/\s+/).filter(Boolean) ?? [];
      if (!labelledBy.length) {
        for (const label of source.labels ?? []) {
          if (!label.id) {
            const id = `rt-label-${++uid3}`;
            label.id = id;
            this._generatedLabelIds.push({ label, id });
          }
          labelledBy.push(label.id);
        }
      }
      this._setSurfaceAttributes({
        "aria-label": source.getAttribute("aria-label") || null,
        "aria-labelledby": labelledBy.length ? labelledBy.join(" ") : null,
        "aria-describedby": source.getAttribute("aria-describedby"),
        "aria-invalid": source.getAttribute("aria-invalid"),
        "aria-required": String(source.required),
        spellcheck: String(source.spellcheck),
        autocapitalize: source.getAttribute("autocapitalize"),
        "data-placeholder": source.placeholder || ""
      });
    }
    _syncEditableState() {
      const disabled = this.disabled;
      this._setSurfaceAttributes({
        contenteditable: String(this.editable),
        tabindex: disabled ? "-1" : "0",
        "aria-disabled": String(disabled),
        "aria-readonly": String(this.source.readOnly)
      });
      this.shell.toggleAttribute("data-disabled", disabled);
      this.shell.toggleAttribute("data-readonly", this.source.readOnly);
      if (!this.editable) {
        this._cancelLinkRequest();
        this.#assistant?.reset();
        this._closeSuggestions();
      }
      this._updateToolbarState();
    }
    _setSurfaceAttributes(attributes) {
      const surface = this.surface;
      const changes = Object.entries(attributes).filter(([name, value]) => surface.getAttribute(name) !== value);
      if (!changes.length)
        return;
      const apply = () => {
        for (const [name, value] of changes) {
          if (value == null)
            surface.removeAttribute(name);
          else
            surface.setAttribute(name, value);
        }
      };
      if (this.squire)
        this.squire.modifyDocument(apply);
      else
        apply();
    }
    _restrictShortcuts() {
      for (const modifier of ["Ctrl-", "Meta-"]) {
        this.squire.setKeyHandler(`${modifier}u`, (_editor, event) => event.preventDefault());
        for (const key of ["Shift-5", "Shift-6", "Shift-7", "d"])
          this.squire.setKeyHandler(`${modifier}${key}`, null);
      }
    }
    _restrictLinkDetection() {
      const pattern = this.squire.linkRegExp;
      const source = pattern.source;
      const urlStart = String.raw`\b(?:((?:`;
      const emailStart = String.raw`([\w\-.%+]{1,64}@`;
      if (!source.startsWith(urlStart) || !source.includes("(?:ht|f)tps?") || !source.includes(emailStart)) {
        this.squire.linkRegExp = /(?!)/;
        return;
      }
      const restricted = source.replace("(?:ht|f)tps?", "https?").replace(urlStart, String.raw`(?:(\b(?:`).replace(emailStart, String.raw`(?:^|[^\w\-.%+])((?=[\w\-.%+]{1,64}@)[\w%+-](?:[\w\-.%+]{0,62}[\w%+-])?@`);
      this.squire.linkRegExp = new LinkDetectionRegExp(restricted, pattern.flags);
    }
    _createSuggestionPopup() {
      const doc = this.source.ownerDocument;
      const popup = doc.createElement("div");
      popup.className = "rt-suggestions";
      popup.id = `rt-suggestions-${++uid3}`;
      popup.setAttribute("role", "listbox");
      popup.setAttribute("aria-label", this.options.suggestionsLabel);
      popup.hidden = true;
      if ("showPopover" in popup)
        popup.setAttribute("popover", "manual");
      this.shell.append(popup);
      if (this.options.suggestions.length) {
        this._setSurfaceAttributes({
          "aria-autocomplete": "list",
          "aria-haspopup": "listbox",
          "aria-controls": popup.id
        });
      }
      return popup;
    }
    _onEditorKeydown(event) {
      if (!this.editable) {
        const copyOrSelect = (event.ctrlKey || event.metaKey) && !event.altKey && ["a", "c"].includes(event.key.toLowerCase());
        if (!NAVIGATION_KEYS.has(event.key) && !copyOrSelect)
          event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (event.isComposing || event.keyCode === 229)
        return;
      if (this._suggestionItems.length) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const delta = event.key === "ArrowDown" ? 1 : -1;
          this._setActiveSuggestion((this._activeSuggestion + delta + this._suggestionItems.length) % this._suggestionItems.length);
          return;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          this._selectSuggestion(this._activeSuggestion);
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          this._closeSuggestions();
          return;
        }
      }
      if ((event.key === "Backspace" || event.key === "Delete") && this._removeAdjacentMention(event.key)) {
        event.preventDefault();
        return;
      }
      if (!NAVIGATION_KEYS.has(event.key))
        this._selectWholeMentions();
    }
    _handOverFiles(event) {
      const data = "clipboardData" in event ? event.clipboardData : event.dataTransfer;
      const files = [...data?.files ?? []];
      if (!data || !files.length || data.getData("text/plain").trim())
        return false;
      event.preventDefault();
      event.stopPropagation();
      if (!this.editable)
        return true;
      this.source.dispatchEvent(new CustomEvent("richtext:files", {
        bubbles: true,
        detail: { files, source: event.type, richText: this }
      }));
      return true;
    }
    _pasteLinkOverSelection(event) {
      const text = event.clipboardData?.getData("text/plain").trim() ?? "";
      const range = this.squire.getSelection();
      if (!text || range.collapsed || !range.toString().trim())
        return;
      const match = this.squire.linkRegExp.exec(text);
      if (!match || match[0].length !== text.length)
        return;
      const href = match[1] ? /^https?:/i.test(match[1]) ? match[1] : `http://${match[1]}` : `mailto:${match[0]}`;
      if (!isSafeHref(href))
        return;
      if (!editedLinkForRange(range) && selectionIncludesMention(range)) {
        event.preventDefault();
        event.stopPropagation();
        this.source.dispatchEvent(new CustomEvent("richtext:linkerror", {
          bubbles: true,
          detail: { reason: "mention", href }
        }));
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      applyLinkEdit(this.squire, { href }, range, this.surface, editedLinkForRange(range));
    }
    _selectWholeMentions() {
      const range = this.squire.getSelection();
      if (range.collapsed)
        return;
      const start = closestMention(range.startContainer, this.surface);
      const end = closestMention(range.endContainer, this.surface);
      if (!start && !end)
        return;
      const next = range.cloneRange();
      if (start)
        next.setStartBefore(start);
      if (end)
        next.setEndAfter(end);
      this.squire.setSelection(next);
    }
    _removeAdjacentMention(key) {
      const range = this.squire.getSelection();
      if (!range.collapsed)
        return false;
      const mention = adjacentMention(range, key === "Backspace" ? -1 : 1, this.surface);
      if (!mention)
        return false;
      const detail = mentionFromElement(mention);
      this.squire.saveUndoState(range.cloneRange());
      const parent = mention.parentNode;
      if (!parent)
        return false;
      const index = [...parent.childNodes].indexOf(mention);
      mention.remove();
      const next = this.source.ownerDocument.createRange();
      next.setStart(parent, Math.max(0, Math.min(index, parent.childNodes.length)));
      next.collapse(true);
      this.squire.setSelection(next);
      this.squire.focus();
      queueMicrotask(() => this._syncFromEditor(true));
      this.source.dispatchEvent(new CustomEvent("richtext:mentionremove", { bubbles: true, detail }));
      return true;
    }
    async _updateSuggestion() {
      const providers = this.options.suggestions;
      const reset = () => {
        this._suggestionKey = null;
        this._closeSuggestions();
      };
      if (!providers.length || this._composing || !this.editable)
        return reset();
      const range = this.squire.getSelection();
      if (!range.collapsed || !(range.startContainer instanceof Text))
        return reset();
      if (closestMention(range.startContainer, this.surface))
        return reset();
      const textBeforeCaret = range.startContainer.data.slice(0, range.startOffset);
      const match = matchSuggestionText(textBeforeCaret, providers.map((provider) => provider.trigger));
      if (!match)
        return reset();
      const provider = providers.find((entry) => entry.trigger === match.trigger);
      if (!provider || match.query.length < (provider.minChars ?? 0))
        return reset();
      const previous = this._suggestionKey;
      if (previous && previous.node === range.startContainer && previous.start === match.start && previous.query === match.query && previous.provider === provider) {
        return;
      }
      this._suggestionKey = { node: range.startContainer, start: match.start, query: match.query, provider };
      const replaceRange = this.source.ownerDocument.createRange();
      replaceRange.setStart(range.startContainer, match.start);
      replaceRange.setEnd(range.startContainer, range.startOffset);
      this._suggestionAbort?.abort();
      const controller = new AbortController;
      this._suggestionAbort = controller;
      const context = {
        trigger: match.trigger,
        query: match.query,
        signal: controller.signal,
        richText: this
      };
      if (this._suggestionItems.length) {
        if (this._suggestionProvider === provider)
          this._suggestionContext = { ...context, range: replaceRange };
        else
          this._hideSuggestionRows();
      }
      try {
        const items = await provider.search(match.query, context);
        if (controller.signal.aborted)
          return;
        this._suggestionAbort = null;
        if (!Array.isArray(items) || !items.length) {
          this._closeSuggestions();
          return;
        }
        this._suggestionContext = { ...context, range: replaceRange };
        this._suggestionItems = items;
        this._suggestionProvider = provider;
        this._activeSuggestion = 0;
        this._renderSuggestions();
      } catch (error) {
        if (controller.signal.aborted)
          return;
        this._closeSuggestions();
        this.source.dispatchEvent(new CustomEvent("richtext:suggestionerror", { bubbles: true, detail: { error, provider } }));
      }
    }
    _renderSuggestions() {
      const provider = this._suggestionProvider;
      const context = this._suggestionContext;
      if (!provider || !context)
        return;
      this.suggestionPopup.replaceChildren();
      this._suggestionItems.forEach((item, index) => {
        const option = this.source.ownerDocument.createElement("div");
        option.className = "rt-suggestion";
        option.id = `${this.suggestionPopup.id}-option-${index}`;
        option.dataset.index = String(index);
        option.setAttribute("role", "option");
        option.setAttribute("aria-selected", String(index === this._activeSuggestion));
        const rendered = provider.renderItem?.(item, context);
        if (rendered instanceof Node)
          option.append(rendered);
        else
          option.textContent = suggestionLabel(provider, item);
        this.suggestionPopup.append(option);
      });
      this._openSuggestions();
      this._setActiveSuggestion(this._activeSuggestion);
    }
    _openSuggestions() {
      this.suggestionPopup.hidden = false;
      if (this.suggestionPopup.hasAttribute("popover")) {
        try {
          if (!this.suggestionPopup.matches(":popover-open"))
            this.suggestionPopup.showPopover();
        } catch {}
      }
      this.suggestionPopup.style.removeProperty("--available-height");
      this._positionSuggestion();
      this._stopSuggestionAutoUpdate?.();
      this._stopSuggestionAutoUpdate = autoUpdate(null, this.suggestionPopup, () => this._positionSuggestion());
    }
    _positionSuggestion() {
      if (!this._suggestionItems.length)
        return;
      const rect = this.squire.getCursorPosition();
      repositionAt(rect.left, rect.bottom, this.suggestionPopup, {
        placement: "bottom-start",
        distance: 4
      });
    }
    _setActiveSuggestion(index) {
      if (!this._suggestionItems.length)
        return;
      this._activeSuggestion = Math.max(0, Math.min(index, this._suggestionItems.length - 1));
      const options = this.suggestionPopup.querySelectorAll("[role=option]");
      for (const option of options) {
        const selected = Number(option.dataset.index) === this._activeSuggestion;
        option.setAttribute("aria-selected", String(selected));
        if (selected) {
          this._setSurfaceAttributes({ "aria-activedescendant": option.id });
          option.scrollIntoView({ block: "nearest" });
        }
      }
    }
    _selectSuggestion(index) {
      const provider = this._suggestionProvider;
      const context = this._suggestionContext;
      const item = this._suggestionItems[index];
      if (!provider || !context || item === undefined || !this.editable)
        return;
      let insertion;
      try {
        if (provider.insert)
          insertion = provider.insert(item, context);
        else if (provider.kind === "mention") {
          const label = suggestionLabel(provider, item);
          insertion = {
            type: "mention",
            id: provider.getId?.(item) ?? String(item?.id ?? ""),
            label: label.startsWith(provider.trigger) ? label : `${provider.trigger}${label}`,
            mentionType: provider.mentionType ?? "mention"
          };
        } else {
          insertion = { type: "text", text: suggestionLabel(provider, item) };
        }
        if (insertion.type === "mention" && (!String(insertion.id ?? "").trim() || !String(insertion.label ?? "").trim())) {
          throw new TypeError("A mention requires non-empty id and label values.");
        }
      } catch (error) {
        this.source.dispatchEvent(new CustomEvent("richtext:suggestionerror", { bubbles: true, detail: { error, provider } }));
        return;
      }
      this._closeSuggestions();
      this.squire.setSelection(context.range);
      if (insertion.type === "mention") {
        this._insertMention({ id: insertion.id, label: insertion.label, type: insertion.mentionType ?? "mention" }, context.range);
        this.source.dispatchEvent(new CustomEvent("richtext:mentionselect", {
          bubbles: true,
          detail: { item, provider, mention: insertion }
        }));
      } else if (insertion.type === "html") {
        this.squire.insertHTML(insertion.html);
      } else {
        this.squire.insertPlainText(insertion.text, false);
      }
      this.squire.focus();
    }
    _insertMention(mention, range) {
      const id = String(mention.id ?? "").trim();
      const label = String(mention.label ?? "").trim();
      const type = String(mention.type ?? "mention").trim() || "mention";
      if (!id || !label)
        throw new TypeError("A mention requires non-empty id and label values.");
      const span = this.source.ownerDocument.createElement("span");
      span.setAttribute("data-rt-mention", type);
      span.setAttribute("data-id", id);
      span.setAttribute("contenteditable", "false");
      span.textContent = label;
      this.squire.setSelection(range);
      this.squire.insertHTML(`${span.outerHTML} `);
    }
    _closeSuggestions() {
      this._suggestionAbort?.abort();
      this._suggestionAbort = null;
      this._hideSuggestionRows();
    }
    _hideSuggestionRows() {
      this._suggestionItems = [];
      this._suggestionProvider = null;
      this._suggestionContext = null;
      this._stopSuggestionAutoUpdate?.();
      this._stopSuggestionAutoUpdate = null;
      if (this.options.suggestions.length) {
        this._setSurfaceAttributes({ "aria-activedescendant": null });
      }
      if (this.suggestionPopup?.hasAttribute("popover")) {
        try {
          if (this.suggestionPopup.matches(":popover-open"))
            this.suggestionPopup.hidePopover();
        } catch {}
      }
      if (this.suggestionPopup) {
        this.suggestionPopup.hidden = true;
        this.suggestionPopup.replaceChildren();
      }
    }
  }
  function defaultLinkRequest(context) {
    return context.richText._requestLinkWithPanel(context);
  }
  function normalizeLinkAnswer(answer) {
    if (answer == null)
      return null;
    if (typeof answer === "string")
      return { href: answer.trim() };
    if (typeof answer !== "object")
      throw new TypeError("A link answer must be a string, an object or null.");
    if (typeof answer.href !== "string")
      throw new TypeError("A link result requires a string href.");
    const result = { href: answer.href.trim() };
    if (answer.text != null) {
      if (typeof answer.text !== "string")
        throw new TypeError("A link result text must be a string.");
      if (answer.text.trim())
        result.text = answer.text;
    }
    if (answer.target != null) {
      if (answer.target !== "_self" && answer.target !== "_blank") {
        throw new TypeError('A link result target must be "_self" or "_blank".');
      }
      result.target = answer.target;
    }
    return result;
  }
  function suggestionLabel(provider, item) {
    return String(provider.getLabel?.(item) ?? item?.label ?? item?.name ?? item ?? "");
  }
  function closestMention(node, root) {
    const element = node instanceof Element ? node : node.parentElement;
    const mention = element?.closest("[data-rt-mention]");
    return mention instanceof HTMLElement && mention !== root && root.contains(mention) ? mention : null;
  }
  function stepOut(node, direction, root) {
    let current = node;
    while (current && current !== root) {
      const sibling = direction < 0 ? current.previousSibling : current.nextSibling;
      if (sibling)
        return sibling;
      current = current.parentNode;
      if (current instanceof Element && BLOCK_BOUNDARY.test(current.nodeName))
        return null;
    }
    return null;
  }
  function adjacentMention(range, direction, root) {
    const container = range.startContainer;
    const offset = range.startOffset;
    const inside = closestMention(container, root);
    if (inside)
      return inside;
    let node;
    if (container instanceof Text) {
      const rest = direction < 0 ? container.data.slice(0, offset) : container.data.slice(offset);
      if (!INVISIBLE_TEXT.test(rest))
        return null;
      node = stepOut(container, direction, root);
    } else {
      node = container.childNodes[direction < 0 ? offset - 1 : offset] ?? stepOut(container, direction, root);
    }
    while (node) {
      if (node instanceof Text) {
        if (!INVISIBLE_TEXT.test(node.data))
          return null;
        node = stepOut(node, direction, root);
      } else if (node instanceof HTMLElement) {
        if (node.hasAttribute("data-rt-mention"))
          return node;
        if (BLOCK_BOUNDARY.test(node.nodeName))
          return null;
        node = (direction < 0 ? node.lastChild : node.firstChild) ?? stepOut(node, direction, root);
      } else {
        node = stepOut(node, direction, root);
      }
    }
    return null;
  }
  function firstInvalidControl(source) {
    const controls = source.form ? [...source.form.elements] : [source];
    return controls.find((control) => {
      const field = control;
      return field.willValidate === true && !field.validity.valid;
    }) ?? null;
  }

  // src/rich-text-element.js
  class RichTextElement extends HTMLElement {
    static get observedAttributes() {
      return ["toolbar"];
    }
    constructor() {
      super();
      this._richText = null;
      this._options = {};
      this._sourceObserver = null;
      this._revision = 0;
      this._rebuildQueued = false;
      this._readyResolvers = [];
      this.#upgradeProperty("options");
    }
    connectedCallback() {
      const revision = ++this._revision;
      queueMicrotask(() => {
        if (revision !== this._revision || !this.isConnected)
          return;
        this.upgrade();
      });
    }
    disconnectedCallback() {
      const revision = ++this._revision;
      queueMicrotask(() => {
        if (revision !== this._revision || this.isConnected)
          return;
        this.dispose();
      });
    }
    attributeChangedCallback(_name, oldValue, newValue) {
      if (oldValue === newValue || !this._richText)
        return;
      this.#scheduleRebuild();
    }
    get source() {
      return this._richText?.source ?? this.#findSource();
    }
    get richText() {
      return this._richText;
    }
    get options() {
      return { ...this._options };
    }
    set options(value) {
      if (value == null)
        value = {};
      if (typeof value !== "object")
        throw new TypeError("rich-text options must be an object");
      this._options = { ...value };
      if (this._richText)
        this.#scheduleRebuild();
    }
    configure(options = {}) {
      this.options = { ...this._options, ...options };
      return this;
    }
    upgrade() {
      this.#watchSource();
      const source = this.#findSource();
      if (!source) {
        this._richText?.dispose();
        this._richText = null;
        return null;
      }
      if (this._richText?.source === source)
        return this._richText.refresh();
      this._richText?.dispose();
      this._richText = new RichText(source, this.#resolvedOptions());
      const ready = this._readyResolvers.splice(0);
      for (const resolve of ready)
        resolve(this._richText);
      this.dispatchEvent(new CustomEvent("richtext:ready", {
        bubbles: true,
        detail: { richText: this._richText, source }
      }));
      return this._richText;
    }
    whenReady() {
      if (this._richText)
        return Promise.resolve(this._richText);
      return new Promise((resolve) => this._readyResolvers.push(resolve));
    }
    dispose() {
      this._sourceObserver?.disconnect();
      this._sourceObserver = null;
      this._richText?.dispose();
      this._richText = null;
    }
    #findSource() {
      for (const child of this.children) {
        if (child instanceof HTMLTextAreaElement)
          return child;
      }
      return null;
    }
    #watchSource() {
      if (this._sourceObserver)
        return;
      this._sourceObserver = new MutationObserver(() => {
        if (this.isConnected && this.#findSource() !== this._richText?.source)
          this.upgrade();
      });
      this._sourceObserver.observe(this, { childList: true });
    }
    #resolvedOptions() {
      const attrs = {};
      if (this.hasAttribute("toolbar"))
        attrs.toolbar = this.getAttribute("toolbar") ?? undefined;
      return { ...attrs, ...this._options };
    }
    #scheduleRebuild() {
      if (this._rebuildQueued)
        return;
      this._rebuildQueued = true;
      queueMicrotask(() => {
        this._rebuildQueued = false;
        if (!this.isConnected || !this._richText)
          return;
        const previous = this._richText;
        const active = this.ownerDocument.activeElement;
        const focused = Boolean(active && previous.shell.contains(active));
        const command = active instanceof HTMLElement ? active.dataset.command : null;
        const range = focused ? previous.squire.getSelection() : null;
        const start = range ? selectionPath(range.startContainer, previous.surface) : null;
        const end = range ? selectionPath(range.endContainer, previous.surface) : null;
        const startOffset = range?.startOffset ?? 0;
        const endOffset = range?.endOffset ?? 0;
        previous.dispose();
        this._richText = null;
        const next = this.upgrade();
        if (!focused || !next || next.disabled)
          return;
        next.focus();
        if (start && end) {
          const startNode = selectionNode(start, next.surface);
          const endNode = selectionNode(end, next.surface);
          if (startNode && endNode) {
            const restored = this.ownerDocument.createRange();
            restored.setStart(startNode, Math.min(startOffset, nodeLength(startNode)));
            restored.setEnd(endNode, Math.min(endOffset, nodeLength(endNode)));
            next.squire.setSelection(restored);
          }
        }
        if (command) {
          const button = [...next.toolbar.querySelectorAll("button")].find((button) => button.dataset.command === command && !button.disabled);
          button?.focus();
        }
      });
    }
    #upgradeProperty(name) {
      if (!Object.hasOwn(this, name))
        return;
      const value = Reflect.get(this, name);
      Reflect.deleteProperty(this, name);
      Reflect.set(this, name, value);
    }
  }
  function defineRichText() {
    if (!customElements.get("rich-text"))
      customElements.define("rich-text", RichTextElement);
    return RichTextElement;
  }
  function selectionPath(node, root) {
    const path = [];
    while (node !== root) {
      const parent = node.parentNode;
      if (!parent)
        return null;
      path.unshift([...parent.childNodes].indexOf(node));
      node = parent;
    }
    return path;
  }
  function selectionNode(path, root) {
    let node = root;
    for (const index of path) {
      if (!node.childNodes[index])
        return null;
      node = node.childNodes[index];
    }
    return node;
  }
  function nodeLength(node) {
    return node.nodeType === 3 ? node.textContent?.length ?? 0 : node.childNodes.length;
  }

  // src/define.js
  defineRichText();
})();
