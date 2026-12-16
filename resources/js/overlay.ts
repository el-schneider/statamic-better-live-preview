/**
 * Runs inside the Live Preview page. Decodes the field paths hidden in text and attributes,
 * strips them from the DOM, maps elements and set regions to fields, and tells the CP which
 * field to open when the editor clicks. Injected only into Live Preview responses.
 *
 * Headless frontends start it through the npm package instead. Their framework owns the DOM
 * and hydrates against it, so the overlay leaves the payloads in place and reads around them.
 */
import { breadcrumb, createUrlMatcher, isParentMessage, parseConfig, setFieldsOfKind } from './overlay-model';
import { decode, mayHavePayload } from './stega';
import type { Body, FrameMessage, OverlayConfig } from './types';

const SOURCE = 'statamic-better-live-preview';
const HOVER_ATTRIBUTE = 'data-better-live-preview-hover';
const LABELLED_ATTRIBUTES = new Set(['alt', 'title', 'aria-label', 'placeholder']);
const LANDMARKS = new Set(['HTML', 'BODY', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE']);
/** Fieldtypes that render linked items, often as cards. */
const RELATIONS = new Set(['entries', 'terms']);
const MEDIA = 'img, picture, video, svg, figure, canvas, iframe';
const URL_ELEMENTS = 'a[href], img, source, video';
const CONFIG = 'script[type="application/json"]#better-live-preview-config';
const URL_ATTRIBUTES = new Set(['href', 'src', 'srcset', 'poster']);
/** Attributes that can carry a payload or point to an asset or page. Others (style, class) change too often to watch. */
const WATCHED_ATTRIBUTES = [...LABELLED_ATTRIBUTES, ...URL_ATTRIBUTES, 'content', 'value'];

interface Target {
    path: string;
    element: Element;
}

/** What the overlay draws for the current target, so moves within it cost nothing. */
interface Drawn {
    target: Target;
    /** Ancestors that clip the target (overflow other than visible), read once per target. */
    clips: Element[];
    chipWidth: number;
    chipHeight: number;
}

/**
 * Starts the overlay with the config InjectOverlay inlined, or headless without one: the CP
 * sends it then. With `cpOrigin`, the overlay talks to no other parent. The returned function
 * removes the overlay again.
 */
export function start(config: OverlayConfig | null, cpOrigin?: string): () => void {
    const headless = config === null;
    // Hot reloads (targets with `refresh: false`) bring a new map with the new body.
    let { map, outline } = config ?? UNCONFIGURED;
    let configText = headless ? undefined : readConfig();
    let matchUrl = createUrlMatcher(map, location.href);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    /** Elements with the field paths whose text, attributes or asset files they show. */
    const marks = new Map<Element, string[]>();
    /**
     * Links to the pages that entries, terms and link fields point to. Weaker evidence: the
     * navigation may link to the same page, so a link counts only inside its field's set.
     */
    const links = new Map<Element, string[]>();
    /** Per text node: where each field's text ends, to tell fields apart that share one text node. */
    let segments = new WeakMap<Text, { end: number; path: string }[]>();
    /** Element → set paths and multi-element field paths whose region it is. */
    let regions = new Map<Element, string[]>();
    let regionOf = new Map<string, Element>();

    let parentOrigin: string | null = null;
    let enabled = true;
    let hovered: { element: Element; x: number; y: number } | null = null;
    let drawn: Drawn | null = null;
    let pinned: Target | null = null;
    let stepOut = false;
    let frame = 0;
    /** The last hit test, reused while the pointer stays on the same element. */
    let lastHit: { element: Element; stepOut: boolean; scans: number; target: Target | null } | null = null;
    let scans = 0;
    /** Paths in the page's payloads that the map lacks: a headless page rendered sets the map predates. */
    let unknown: string[] = [];
    /** Statamic updated a headless page's content since its last config, which may add assets and links to the map. */
    let contentUpdated = false;
    // Every listener goes with stop().
    const listeners = new AbortController();
    const { signal } = listeners;

    // --- Scanning -------------------------------------------------------------------------

    function mark(element: Element, paths: string[], into = marks): void {
        const existing = into.get(element) ?? [];
        const added = paths.filter((path) => !existing.includes(path) && Object.hasOwn(map.fields, path));
        // Payloads cut short by a template (`truncate`) leave nothing to mark.
        if (added.length) into.set(element, [...existing, ...added]);
    }

    /** The element's strong marks and the links that apply where it is. */
    function pathsOf(element: Element): string[] {
        const linked = (links.get(element) ?? []).filter((path) => {
            const set = map.fields[path]?.set;
            return !set || regionOf.get(set)?.contains(element);
        });

        return [...(marks.get(element) ?? []), ...linked];
    }

    function scan(): void {
        const walker = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
        const found = new Set<string>();
        // Headless pages keep their payloads, so every scan finds them all and starts over.
        if (headless) {
            marks.clear();
            links.clear();
            segments = new WeakMap();
        }

        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            const decoded = decode(node.data);
            if (!decoded) continue;

            if (!headless) node.data = decoded.text;
            segments.set(
                node,
                decoded.payloads.map(({ payload, offset, rawEnd }) => ({
                    // Caret offsets count the characters the node holds, payloads included.
                    end: headless ? rawEnd : offset,
                    path: payload.path,
                })),
            );
            for (const { payload } of decoded.payloads) found.add(payload.path);
            if (node.parentElement && document.body.contains(node.parentElement)) {
                mark(
                    node.parentElement,
                    decoded.payloads.map(({ payload }) => payload.path),
                );
            }
        }

        for (const element of document.querySelectorAll('*')) {
            for (const attribute of Array.from(element.attributes)) {
                const decoded = decode(attribute.value);
                if (!decoded) continue;

                if (!headless) element.setAttribute(attribute.name, decoded.text);
                for (const { payload } of decoded.payloads) found.add(payload.path);
                if (LABELLED_ATTRIBUTES.has(attribute.name) && document.body.contains(element)) {
                    mark(
                        element,
                        decoded.payloads.map(({ payload }) => payload.path),
                    );
                }
            }
        }

        for (const element of document.body.querySelectorAll(URL_ELEMENTS)) {
            const urls = [
                element.getAttribute('href'),
                element.getAttribute('src'),
                element.getAttribute('poster'),
                ...(element.getAttribute('srcset') ?? '')
                    .split(',')
                    .map((candidate) => candidate.trim().split(/\s+/)[0]),
            ].filter((url): url is string => !!url);
            const fields = urls.flatMap(matchUrl);
            const target = element.tagName === 'SOURCE' && element.parentElement ? element.parentElement : element;

            mark(
                target,
                fields.filter((field) => map.fields[field]?.type === 'assets'),
            );
            mark(
                target,
                fields.filter((field) => map.fields[field]?.type !== 'assets'),
                links,
            );
        }

        for (const list of [marks, links]) {
            for (const element of list.keys()) {
                if (!element.isConnected) list.delete(element);
            }
        }

        unknown = [...found].filter((path) => !Object.hasOwn(map.fields, path));
        computeRegions();
        scans++;
    }

    /**
     * A region is the lowest common ancestor of a set's (or a multi-block field's) marked
     * elements. Set regions widen as long as they hold nothing marked from elsewhere, so images
     * and buttons around a block's text belong to the block. Paths whose elements interleave
     * with other fields get no region.
     */
    function computeRegions(): void {
        regions = new Map();
        regionOf = new Map();

        const marked = [...marks];
        const within = (path: string, candidate: string) => candidate === path || candidate.startsWith(path + '.');
        const holdsOnly = (path: string, region: Element, elements = marked) =>
            elements.every(
                ([element, paths]) => !region.contains(element) || paths.some((candidate) => within(path, candidate)),
            );
        const counts = new Map<string, number>();
        for (const paths of marks.values()) for (const path of paths) counts.set(path, (counts.get(path) ?? 0) + 1);

        const paths = [...Object.keys(map.sets), ...[...counts].filter(([, count]) => count > 1).map(([path]) => path)];

        for (const path of paths) {
            // Elements that also point elsewhere (a link to a page several fields link to) don't place the region.
            const own = marked.filter(([, candidates]) => candidates.every((candidate) => within(path, candidate)));
            if (!own.length) continue;

            let region = commonAncestor(own.map(([element]) => element));
            if (LANDMARKS.has(region.tagName) || !holdsOnly(path, region)) continue;

            if (Object.hasOwn(map.sets, path)) {
                while (
                    region.parentElement &&
                    !LANDMARKS.has(region.parentElement.tagName) &&
                    holdsOnly(path, region.parentElement)
                ) {
                    region = region.parentElement;
                }
            }

            regionOf.set(path, region);
            regions.set(region, [...(regions.get(region) ?? []), path]);
        }

        // A relation field's region is the common ancestor of at least two of its own links, never wider:
        // a grid of linked cards. Links in the site's chrome, in another field's text or in another set don't count.
        const relations = new Set(
            Object.keys(map.fields).filter(
                (path) => RELATIONS.has(map.fields[path].type) && !!map.fields[path].urls?.length,
            ),
        );
        if (!relations.size || !links.size) return;

        /** Inside another field's text (an inline link in the body) or inside a set the relation is not part of. */
        const fencedOff = (link: Element, relation: string) => {
            for (let element = link.parentElement; element; element = element.parentElement) {
                if (marks.get(element)?.some((path) => !within(relation, path))) return true;
                if (regions.get(element)?.some((path) => Object.hasOwn(map.sets, path) && !within(path, relation))) {
                    return true;
                }
            }

            return false;
        };

        const activeLinks: [Element, string[]][] = [];
        const ownLinks = new Map<string, Element[]>();
        for (const element of links.keys()) {
            const paths = pathsOf(element);
            if (!paths.length) continue;
            activeLinks.push([element, paths]);

            const relation = paths.find((path) => relations.has(path));
            if (!relation || !paths.every((path) => within(relation, path))) continue;
            if (inChrome(element) || fencedOff(element, relation)) continue;
            ownLinks.set(relation, [...(ownLinks.get(relation) ?? []), element]);
        }

        const elements = [...marked, ...activeLinks];
        for (const [path, own] of ownLinks) {
            if (own.length < 2) continue;

            const region = commonAncestor(own);
            if (LANDMARKS.has(region.tagName) || !holdsOnly(path, region, elements)) continue;

            regionOf.set(path, region);
            regions.set(region, [...(regions.get(region) ?? []), path]);
        }
    }

    // --- Targets --------------------------------------------------------------------------

    /** Innermost first: the field under the pointer, then its set, then the sets around that. */
    function targetsAt(start: Element, x: number, y: number): Target[] {
        const targets: Target[] = [];
        const add = (path: string, element: Element) => {
            if (!targets.some((target) => target.path === path)) targets.push({ path, element });
        };

        for (let element: Element | null = start; element; element = element.parentElement) {
            const paths = pathsOf(element);
            if (paths.length) {
                const path = pickPath(element, paths, x, y);
                // Not the region elsewhere: a related item's card while the pointer is on its link in the navigation.
                const region = regionOf.get(path);
                add(path, region?.contains(element) ? region : element);
            }

            for (const path of regions.get(element) ?? []) {
                if (Object.hasOwn(map.sets, path) && !targets.length) {
                    const field = fieldByKind(start, element, path);
                    if (field) add(field.path, field.element);
                }
                add(path, element);
            }
        }

        return targets;
    }

    /** Several fields in one element: the one under the caret, else the one inside the surrounding set. */
    function pickPath(element: Element, paths: string[], x: number, y: number): string {
        if (paths.length === 1) return paths[0];

        const caret = caretAt(x, y);
        if (caret && caret.node.parentElement === element) {
            const segment = segments.get(caret.node)?.find(({ end }) => caret.offset <= end);
            if (segment) return segment.path;
        }

        return (
            paths.find((path) => {
                const set = map.fields[path]?.set;
                return set && regionOf.get(set)?.contains(element);
            }) ?? paths[0]
        );
    }

    /** Unmarked images and links inside a set go to the set's assets or link fields, in document order. */
    function fieldByKind(start: Element, region: Element, set: string): Target | null {
        for (const kind of ['media', 'link'] as const) {
            const selector = kind === 'media' ? MEDIA : 'a[href]';
            const element = start.closest(selector);
            if (!element || !region.contains(element)) continue;

            const fields = setFieldsOfKind(map, set, kind);
            if (!fields.length) continue;

            const unmarked = [...region.querySelectorAll(selector)].filter(
                (candidate) => !pathsOf(candidate).length && !candidate.parentElement?.closest(selector),
            );
            const index = Math.max(0, unmarked.indexOf(element.parentElement?.closest(selector) ?? element));

            return { path: fields[Math.min(index, fields.length - 1)], element };
        }

        return null;
    }

    function elementsFor(path: string): Element[] {
        const region = regionOf.get(path);
        if (region) return [region];

        return [...new Set([...marks.keys(), ...links.keys()])].filter((element) => pathsOf(element).includes(path));
    }

    // --- Drawing -------------------------------------------------------------------------

    // Built without parsing HTML. Constructed stylesheets also pass a CSP without 'unsafe-inline'.
    const host = document.createElement('better-live-preview');
    const shadow = host.attachShadow({ mode: 'closed' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(styles(outline));
    shadow.adoptedStyleSheets = [sheet];
    const box = document.createElement('div');
    box.className = 'box';
    box.hidden = true;
    const chip = document.createElement('div');
    chip.className = 'chip';
    chip.setAttribute('role', 'status');
    chip.hidden = true;
    shadow.append(box, chip);

    for (const [property, value] of Object.entries(HOST_STYLES)) host.style.setProperty(property, value, 'important');
    host.setAttribute('popover', 'manual');

    const cursorSheet = new CSSStyleSheet();
    cursorSheet.replaceSync(`[${HOVER_ATTRIBUTE}] { cursor: pointer !important; }`);

    function mount(): void {
        if (host.isConnected) return;

        // Outside the body, which hot reloads replace.
        document.documentElement.append(host);
        if (!document.adoptedStyleSheets.includes(cursorSheet)) {
            document.adoptedStyleSheets = [...document.adoptedStyleSheets, cursorSheet];
        }
        // The top layer stays above every stacking context of the site.
        host.showPopover?.();
    }

    /** Draws the target. Only a new target writes to the DOM; the same one only moves. */
    function show(target: Target | null): void {
        if (drawn && target && drawn.target.path === target.path && drawn.target.element === target.element) {
            return position();
        }

        drawn?.target.element.removeAttribute(HOVER_ATTRIBUTE);

        if (!target) {
            drawn = null;
            box.hidden = true;
            chip.hidden = true;
            return;
        }

        if (!pinned) target.element.setAttribute(HOVER_ATTRIBUTE, '');

        const crumbs = breadcrumb(map, target.path);
        chip.replaceChildren(
            ...crumbs.flatMap((crumb, index) => {
                const part = document.createElement('span');
                part.textContent = crumb;
                if (index === crumbs.length - 1) part.className = 'current';
                return index ? [separator(), part] : [part];
            }),
        );
        chip.hidden = false;

        // Reads for the new target, in one go: one style and layout pass per target change.
        const style = getComputedStyle(target.element);
        const chipRect = chip.getBoundingClientRect();
        drawn = {
            target,
            clips: clippingAncestors(target.element),
            chipWidth: chipRect.width,
            chipHeight: chipRect.height,
        };
        box.style.borderRadius = style.borderRadius;
        position();
    }

    /** Moves box and chip to the target's current place: reads rects first, then writes. */
    function position(): void {
        if (!drawn) return;

        const rect = visibleRect(drawn.target.element, drawn.clips);
        if (!rect) {
            box.hidden = true;
            chip.hidden = true;
            return;
        }

        const gap = outline.offset + 4;
        let top = rect.top - drawn.chipHeight - gap;
        if (top < 4) top = rect.bottom + gap;
        if (top + drawn.chipHeight > innerHeight - 4) top = Math.max(4, rect.top + gap);
        const left = Math.min(Math.max(rect.left - outline.offset, 4), Math.max(4, innerWidth - drawn.chipWidth - 4));

        box.hidden = false;
        chip.hidden = false;
        box.style.transform = `translate(${rect.left}px, ${rect.top}px)`;
        box.style.width = `${rect.width}px`;
        box.style.height = `${rect.height}px`;
        chip.style.transform = `translate(${left}px, ${top}px)`;
    }

    // --- Events --------------------------------------------------------------------------

    function setEnabled(next: boolean): void {
        // While Inspect was off, the CP sent no config.
        const askForConfig = next && !enabled && needsConfig();
        enabled = next;
        if (!enabled) {
            pinned = null;
            hovered = null;
            show(null);
            return;
        }
        if (parentOrigin) mount();
        schedule();
        if (askForConfig) announce(true);
    }

    function update(): void {
        frame = 0;
        if (!enabled || !parentOrigin) return show(null);
        if (pinned) return show(pinned);
        if (!hovered) return show(null);

        show(hitTest(hovered.element, hovered.x, hovered.y));
    }

    /** The target under the pointer; cached per element unless the element holds several fields. */
    function hitTest(element: Element, x: number, y: number): Target | null {
        if (lastHit && lastHit.element === element && lastHit.stepOut === stepOut && lastHit.scans === scans) {
            return lastHit.target;
        }

        const targets = targetsAt(element, x, y);
        const target = targets[stepOut && targets.length > 1 ? 1 : 0] ?? null;
        // A text node with fields side by side picks by caret position, so it can't be cached.
        lastHit = (marks.get(element)?.length ?? 0) > 1 ? null : { element, stepOut, scans, target };

        return target;
    }

    function schedule(): void {
        frame ||= requestAnimationFrame(update);
    }

    addEventListener(
        'pointermove',
        (event) => {
            if (!enabled || !(event.target instanceof Element) || event.target === host) return;
            hovered = { element: event.target, x: event.clientX, y: event.clientY };
            stepOut = event.altKey;
            pinned = null;
            schedule();
        },
        { passive: true, signal },
    );

    document.documentElement.addEventListener(
        'pointerleave',
        () => {
            hovered = null;
            schedule();
        },
        { signal },
    );

    addEventListener(
        'focusin',
        (event) => {
            if (!enabled || !(event.target instanceof Element) || !parentOrigin) return;
            const rect = event.target.getBoundingClientRect();
            hovered = { element: event.target, x: rect.left + 1, y: rect.top + 1 };
            pinned = null;
            schedule();
        },
        { signal },
    );

    addEventListener(
        'keydown',
        (event) => {
            if (event.key === 'Alt' && !stepOut) {
                stepOut = true;
                schedule();
            }
            if (event.key === 'Escape') {
                hovered = null;
                pinned = null;
                schedule();
            }
        },
        { signal },
    );

    addEventListener(
        'keyup',
        (event) => {
            if (event.key === 'Alt') {
                stepOut = false;
                schedule();
            }
        },
        { signal },
    );

    // Alt released outside the frame sends no keyup here.
    addEventListener(
        'blur',
        () => {
            stepOut = false;
            schedule();
        },
        { signal },
    );

    // Capture phase, so links, buttons and the site's own handlers never see the click.
    addEventListener(
        'click',
        (event) => {
            if (!enabled || !parentOrigin || !(event.target instanceof Element) || event.target === host) return;

            const targets = targetsAt(event.target, event.clientX, event.clientY);
            const target = targets[event.altKey && targets.length > 1 ? 1 : 0];
            if (!target) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            pinned = null;
            show(target);
            send({ type: 'select', ref: map.ref, path: target.path });
        },
        { capture: true, signal },
    );

    // Scrolling and resizing only move what is drawn, once per frame.
    let reposition = 0;
    const schedulePosition = () => {
        if (drawn) reposition ||= requestAnimationFrame(() => ((reposition = 0), position()));
    };
    addEventListener('scroll', schedulePosition, { capture: true, passive: true, signal });
    addEventListener('resize', schedulePosition, { passive: true, signal });
    const resizeObserver = new ResizeObserver(schedulePosition);
    resizeObserver.observe(document.documentElement);

    addEventListener(
        'message',
        (event: MessageEvent<unknown>) => {
            if (event.source !== window.parent || event.origin === 'null') return;
            if (headless && event.origin === parentOrigin && isContentUpdate(event.data)) {
                contentUpdated = true;
                announce(true);
                return;
            }
            if (!isParentMessage(event.data)) return;
            // The first `init` names the CP's origin; later messages must come from it.
            if (parentOrigin === null && event.data.type === 'init' && (cpOrigin ?? event.origin) === event.origin) {
                parentOrigin = event.origin;
            }
            if (event.origin !== parentOrigin) return;

            if (event.data.type === 'init') {
                setEnabled(event.data.inspect);
                return;
            }

            if (event.data.type === 'config') {
                if (!headless) return;
                contentUpdated = false;
                const text = JSON.stringify(event.data.config);
                // The map did not change: nothing to rescan.
                if (text === configText) return;
                configText = text;
                configure(event.data.config);
                refresh();
                return;
            }

            if (event.data.type === 'inspect') {
                setEnabled(event.data.enabled);
                return;
            }

            if (event.data.type === 'highlight') {
                if (!enabled) return;
                const elements = event.data.path ? elementsFor(event.data.path) : [];
                const element = elements.find((candidate) => candidate.checkVisibility()) ?? elements[0];
                pinned = element && event.data.path ? { path: event.data.path, element } : null;
                if (
                    pinned &&
                    event.data.reveal &&
                    !visibleRect(pinned.element, clippingAncestors(pinned.element), true)
                ) {
                    pinned.element.scrollIntoView({
                        block: 'center',
                        behavior: reducedMotion.matches ? 'auto' : 'smooth',
                    });
                }
                update();
            }
        },
        { signal },
    );

    function send(message: Body<FrameMessage>): void {
        if (parentOrigin)
            window.parent.postMessage({ source: SOURCE, version: 1, ...message } satisfies FrameMessage, parentOrigin);
    }

    // Frameworks and morphing refreshes add content later. Only changes that can bring a
    // payload or a URL trigger a rescan, batched after the page settles: sites animate
    // style and class attributes on every frame.
    let rescan = 0;
    const observer = new MutationObserver((mutations) => {
        if (!mutations.some(mayAddTargets)) return;
        clearTimeout(rescan);
        rescan = window.setTimeout(refresh, 100);
    });

    function mayAddTargets(mutation: MutationRecord): boolean {
        if (host.contains(mutation.target)) return false;
        if (mutation.type === 'characterData') return mayHavePayload((mutation.target as Text).data);
        if (mutation.type === 'attributes') {
            // Not the payloads that scan() strips, nor script updates to a label or a value.
            const name = mutation.attributeName ?? '';
            return URL_ATTRIBUTES.has(name) || mayHavePayload((mutation.target as Element).getAttribute(name) ?? '');
        }
        if ([...mutation.addedNodes, ...mutation.removedNodes].some(holdsConfig)) return true;

        return [...mutation.addedNodes].some((node) =>
            node instanceof Element
                ? node !== host &&
                  (mayHavePayload(node.outerHTML) || node.matches(URL_ELEMENTS) || !!node.querySelector(URL_ELEMENTS))
                : mayHavePayload(node.textContent ?? ''),
        );
    }

    function configure(next: OverlayConfig): void {
        ({ map, outline } = next);
        matchUrl = createUrlMatcher(map, location.href);
        sheet.replaceSync(styles(outline));
        marks.clear();
        links.clear();
        pinned = null;
    }

    /** Rescans after the page changed, with the new map if a hot reload brought one. */
    function refresh(): void {
        const text = readConfig();
        if (!headless && text !== configText) {
            configText = text;
            // No config: the editor switched Inspect off, and the page has nothing to map.
            configure(parseConfig(text) ?? { map: { ref: map.ref, fields: {}, sets: {} }, outline });
        }

        if (parentOrigin && enabled) mount();
        scan();
        announce();
        schedule();
    }

    let announced = '';

    /** Whether a headless page needs a (new) config: it has none, its content changed, or it renders paths the map lacks. */
    function needsConfig(): boolean {
        return headless && (configText === undefined || contentUpdated || unknown.length > 0);
    }

    /** Tells the CP which paths the page renders, and whether it needs a config, whenever that changes. */
    function announce(force = false): void {
        const paths = [...new Set([...[...marks.values(), ...links.values()].flat(), ...regionOf.keys()])];
        const key = JSON.stringify([map.ref, paths, unknown, needsConfig()]);
        if (key === announced && !force) return;

        announced = key;
        const ready: FrameMessage = {
            source: SOURCE,
            version: 1,
            type: 'ready',
            ref: map.ref,
            paths,
            needsConfig: needsConfig(),
        };
        // InjectOverlay's page cannot know the CP's origin before it answers; it is served for Live Preview requests only.
        window.parent.postMessage(ready, parentOrigin ?? cpOrigin ?? '*');
    }

    // Headless pages keep their payloads; copied text leaves them behind.
    if (headless) addEventListener('copy', copyWithoutPayloads, { signal });

    scan();
    announce();
    // After the first scan, so stripping its payloads does not schedule another.
    observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeFilter: WATCHED_ATTRIBUTES,
    });

    return () => {
        listeners.abort();
        resizeObserver.disconnect();
        observer.disconnect();
        clearTimeout(rescan);
        cancelAnimationFrame(frame);
        cancelAnimationFrame(reposition);
        drawn?.target.element.removeAttribute(HOVER_ATTRIBUTE);
        host.remove();
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((candidate) => candidate !== cursorSheet);
    };
}

/** A headless overlay before the CP sent its config: nothing maps, so nothing draws. */
const UNCONFIGURED: OverlayConfig = {
    map: { ref: '', fields: {}, sets: {} },
    outline: { color: 'transparent', labelColor: 'transparent', haloColor: null, offset: 0 },
};

function copyWithoutPayloads(event: ClipboardEvent): void {
    const selection = getSelection();
    // A site's own copy handler wins.
    if (event.defaultPrevented || !event.clipboardData || !selection || selection.isCollapsed) return;

    const copied = document.createElement('div');
    for (let index = 0; index < selection.rangeCount; index++)
        copied.append(selection.getRangeAt(index).cloneContents());
    const text = selection.toString();
    // Safari before 18 has no getHTML(); the clipboard then gets plain text only.
    const html = typeof copied.getHTML === 'function' ? copied.getHTML() : '';
    if (!mayHavePayload(text) && !mayHavePayload(html)) return;

    event.clipboardData.setData('text/plain', decode(text)?.text ?? text);
    if (html) event.clipboardData.setData('text/html', decode(html)?.text ?? html);
    event.preventDefault();
}

/** Statamic's message to a `refresh: false` frame after the editor changed the content. */
function isContentUpdate(data: unknown): boolean {
    return (
        typeof data === 'object' && data !== null && (data as { name?: unknown }).name === 'statamic.preview.updated'
    );
}

function holdsConfig(node: Node): boolean {
    return node instanceof Element && (node.matches(CONFIG) || !!node.querySelector(CONFIG));
}

/** InjectOverlay writes the config just before </body>, after the content of the page. */
export function readConfig(): string | undefined {
    return [...document.querySelectorAll(CONFIG)].at(-1)?.textContent ?? undefined;
}

function separator(): HTMLElement {
    const element = document.createElement('span');
    element.className = 'separator';
    element.setAttribute('aria-hidden', 'true');
    element.textContent = '›';
    return element;
}

/** In the site's navigation, banner or footer, where a related item can show up again. A card's own header and footer don't count. */
function inChrome(element: Element): boolean {
    if (element.closest('nav')) return true;

    for (
        let landmark = element.closest('header, footer');
        landmark;
        landmark = landmark.parentElement?.closest('header, footer') ?? null
    ) {
        if (!landmark.parentElement?.closest('article, aside, main, section')) return true;
    }

    return false;
}

function commonAncestor(elements: Element[]): Element {
    let ancestor = elements[0];
    for (const element of elements.slice(1)) {
        while (!ancestor.contains(element) && ancestor.parentElement) ancestor = ancestor.parentElement;
    }
    return ancestor;
}

/** Ancestors whose overflow clips the element. */
function clippingAncestors(element: Element): Element[] {
    const clips: Element[] = [];
    for (
        let parent = element.parentElement;
        parent && parent !== document.documentElement;
        parent = parent.parentElement
    ) {
        const style = getComputedStyle(parent);
        if (style.overflowX !== 'visible' || style.overflowY !== 'visible') clips.push(parent);
    }
    return clips;
}

/** The element's box clipped by its scroll containers and the viewport; null when nothing shows. */
function visibleRect(element: Element, clips: Element[], fully = false): DOMRect | null {
    const rect = element.getBoundingClientRect();
    let { left, top, right, bottom } = rect;

    for (const clip of clips) {
        const bounds = clip.getBoundingClientRect();
        left = Math.max(left, bounds.left);
        top = Math.max(top, bounds.top);
        right = Math.min(right, bounds.right);
        bottom = Math.min(bottom, bounds.bottom);
    }

    left = Math.max(left, 0);
    top = Math.max(top, 0);
    right = Math.min(right, innerWidth);
    bottom = Math.min(bottom, innerHeight);

    if (right - left < 1 || bottom - top < 1) return null;
    if (fully && (left > rect.left || top > rect.top || right < rect.right || bottom < rect.bottom)) return null;

    return new DOMRect(left, top, right - left, bottom - top);
}

function caretAt(x: number, y: number): { node: Text; offset: number } | null {
    const position = document.caretPositionFromPoint?.(x, y);
    if (position?.offsetNode instanceof Text) return { node: position.offsetNode, offset: position.offset };

    // Safari before 26.2.
    const range = (
        document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }
    ).caretRangeFromPoint?.(x, y);
    if (range?.startContainer instanceof Text) return { node: range.startContainer, offset: range.startOffset };

    return null;
}

const HOST_STYLES: Record<string, string> = {
    position: 'fixed',
    inset: '0',
    width: '100vw',
    height: '100vh',
    margin: '0',
    padding: '0',
    border: '0',
    background: 'transparent',
    overflow: 'visible',
    'pointer-events': 'none',
    'z-index': '2147483647',
    display: 'block',
};

function styles(outline: OverlayConfig['outline']): string {
    return `
    :host {
        all: initial;
        --outline-color: var(--better-live-preview-color, ${outline.color});
        --label-color: var(--better-live-preview-label-color, ${outline.labelColor});
        --outline-offset: var(--better-live-preview-offset, ${outline.offset}px);
        --halo-color: var(--better-live-preview-halo-color, ${outline.haloColor ?? 'transparent'});
    }
    .box, .chip { position: fixed; top: 0; left: 0; pointer-events: none; }
    .box {
        box-sizing: border-box;
        outline: 2px solid var(--outline-color);
        outline-offset: var(--outline-offset);
    }
    .box::after {
        content: '';
        position: absolute;
        inset: 0;
        border-radius: inherit;
        outline: 1px solid var(--halo-color);
        outline-offset: calc(var(--outline-offset) + 2px);
    }
    .chip {
        display: flex; gap: 0.35em; align-items: center;
        max-width: calc(100vw - 8px);
        padding: 2px 7px;
        border-radius: 4px;
        background: var(--outline-color);
        color: var(--label-color);
        font: 500 12px/1.5 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
        letter-spacing: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
    }
    .chip .separator { opacity: 0.7; }
    .chip .current { font-weight: 650; }
    [hidden] { display: none !important; }
`;
}
