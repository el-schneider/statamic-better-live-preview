/**
 * Runs inside the Live Preview page. Decodes the field paths hidden in text and attributes,
 * strips them from the DOM, maps elements and set regions to fields, and tells the CP which
 * field to open when the editor clicks. Injected only into Live Preview responses.
 */
import { breadcrumb, createUrlMatcher, setFieldsOfKind } from './overlay-model';
import { decode } from './stega';
import type { Body, FieldMap, FrameMessage, ParentMessage } from './types';

const SOURCE = 'statamic-better-live-preview';
const HOVER_ATTRIBUTE = 'data-better-live-preview-hover';
const LABELLED_ATTRIBUTES = new Set(['alt', 'title', 'aria-label', 'placeholder']);
const LANDMARKS = new Set(['HTML', 'BODY', 'MAIN', 'HEADER', 'FOOTER', 'NAV', 'ASIDE']);
const MEDIA = 'img, picture, video, svg, figure, canvas, iframe';
const URL_ELEMENTS = 'a[href], img, source, video';

interface Target {
    path: string;
    element: Element;
}

function start(map: FieldMap): void {
    const matchUrl = createUrlMatcher(map, location.href);
    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

    /** Elements with the field paths whose text, attributes or asset files they show. */
    const marks = new Map<Element, string[]>();
    /**
     * Links to the pages that entries, terms and link fields point to. Weaker evidence: the
     * navigation may link to the same page, so a link counts only inside its field's set.
     */
    const links = new Map<Element, string[]>();
    /** Per text node: where each payload sat, to tell fields apart that share one text node. */
    const segments = new WeakMap<Text, { end: number; path: string }[]>();
    /** Element → set paths and multi-element field paths whose region it is. */
    let regions = new Map<Element, string[]>();
    let regionOf = new Map<string, Element>();

    let parentOrigin: string | null = null;
    let hovered: { element: Element; x: number; y: number } | null = null;
    let current: Target | null = null;
    let pinned: Target | null = null;
    let stepOut = false;
    let frame = 0;

    // --- Scanning -------------------------------------------------------------------------

    function mark(element: Element, paths: string[], into = marks): void {
        const existing = into.get(element) ?? [];
        const added = paths.filter((path) => !existing.includes(path) && path in map.fields);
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

        for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
            const decoded = decode(node.data);
            if (!decoded) continue;

            node.data = decoded.text;
            segments.set(
                node,
                decoded.payloads.map(({ payload, offset }) => ({ end: offset, path: payload.path })),
            );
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

                element.setAttribute(attribute.name, decoded.text);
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

        computeRegions();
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
        const holdsOnly = (path: string, region: Element) =>
            marked.every(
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

            if (path in map.sets) {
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
                add(path, regionOf.get(path) ?? element);
            }

            for (const path of regions.get(element) ?? []) {
                if (path in map.sets && !targets.length) {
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
            const element = start.closest(kind === 'media' ? MEDIA : 'a[href]');
            if (!element || !region.contains(element)) continue;

            const fields = setFieldsOfKind(map, set, kind);
            if (!fields.length) continue;

            const unmarked = [...region.querySelectorAll(kind === 'media' ? MEDIA : 'a[href]')].filter(
                (candidate) =>
                    !pathsOf(candidate).length &&
                    !candidate.parentElement?.closest(kind === 'media' ? MEDIA : 'a[href]'),
            );
            const index = Math.max(0, unmarked.indexOf(element.parentElement?.closest(MEDIA) ?? element));

            return { path: fields[Math.min(index, fields.length - 1)], element };
        }

        return null;
    }

    function elementsFor(path: string): Element[] {
        const region = regionOf.get(path);
        if (region) return [region];

        return [...new Set([...marks.keys(), ...links.keys()])].filter((element) => pathsOf(element).includes(path));
    }

    // --- Drawing --------------------------------------------------------------------------

    const host = document.createElement('better-live-preview');
    const shadow = host.attachShadow({ mode: 'closed' });
    shadow.innerHTML = `<style>${STYLES}</style><div class="box" part="box"></div><div class="chip" role="status"></div>`;
    const box = shadow.querySelector<HTMLElement>('.box')!;
    const chip = shadow.querySelector<HTMLElement>('.chip')!;

    for (const [property, value] of Object.entries(HOST_STYLES)) host.style.setProperty(property, value, 'important');
    host.setAttribute('popover', 'manual');

    const cursorStyle = document.createElement('style');
    cursorStyle.textContent = `[${HOVER_ATTRIBUTE}], [${HOVER_ATTRIBUTE}] * { cursor: pointer !important; }`;

    function mount(): void {
        if (host.isConnected) return;

        document.body.append(host);
        document.head.append(cursorStyle);
        // The top layer stays above every stacking context of the site.
        host.showPopover?.();
    }

    function show(target: Target | null): void {
        document.querySelector(`[${HOVER_ATTRIBUTE}]`)?.removeAttribute(HOVER_ATTRIBUTE);
        current = target;

        if (!target) {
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
        box.dataset.kind = target.path in map.sets ? 'set' : 'field';
        position();
    }

    function position(): void {
        if (!current) return;

        const rect = visibleRect(current.element);
        if (!rect) {
            box.hidden = true;
            chip.hidden = true;
            return;
        }

        box.hidden = false;
        chip.hidden = false;
        Object.assign(box.style, {
            transform: `translate(${rect.left}px, ${rect.top}px)`,
            width: `${rect.width}px`,
            height: `${rect.height}px`,
            borderRadius: getComputedStyle(current.element).borderRadius,
        });

        const gap = 6;
        const chipRect = chip.getBoundingClientRect();
        let top = rect.top - chipRect.height - gap;
        if (top < gap) top = rect.bottom + gap;
        if (top + chipRect.height > innerHeight - gap) top = Math.max(gap, rect.top + gap);
        const left = Math.min(Math.max(rect.left, gap), Math.max(gap, innerWidth - chipRect.width - gap));
        chip.style.transform = `translate(${left}px, ${top}px)`;
    }

    function pulse(): void {
        if (reducedMotion.matches) return;

        box.animate(
            [
                { outlineOffset: '0px', outlineWidth: '2px' },
                { outlineOffset: '6px', outlineWidth: '4px' },
                { outlineOffset: '0px', outlineWidth: '2px' },
            ],
            {
                duration: 300,
                easing: 'ease-out',
            },
        );
    }

    // --- Events ---------------------------------------------------------------------------

    function update(): void {
        frame = 0;
        if (pinned) return show(pinned);
        if (!hovered || !parentOrigin) return show(null);

        const targets = targetsAt(hovered.element, hovered.x, hovered.y);
        show(targets[stepOut && targets.length > 1 ? 1 : 0] ?? null);
    }

    function schedule(): void {
        frame ||= requestAnimationFrame(update);
    }

    addEventListener(
        'pointermove',
        (event) => {
            if (!(event.target instanceof Element) || event.target === host) return;
            hovered = { element: event.target, x: event.clientX, y: event.clientY };
            stepOut = event.altKey;
            pinned = null;
            schedule();
        },
        { passive: true },
    );

    document.documentElement.addEventListener('pointerleave', () => {
        hovered = null;
        schedule();
    });

    addEventListener('focusin', (event) => {
        if (!(event.target instanceof Element) || !parentOrigin) return;
        const rect = event.target.getBoundingClientRect();
        hovered = { element: event.target, x: rect.left + 1, y: rect.top + 1 };
        pinned = null;
        schedule();
    });

    addEventListener('keydown', (event) => {
        if (event.key === 'Alt' && !stepOut) {
            stepOut = true;
            schedule();
        }
        if (event.key === 'Escape') {
            hovered = null;
            pinned = null;
            schedule();
        }
    });

    addEventListener('keyup', (event) => {
        if (event.key === 'Alt') {
            stepOut = false;
            schedule();
        }
    });

    // Capture phase, so links, buttons and the site's own handlers never see the click.
    addEventListener(
        'click',
        (event) => {
            if (!parentOrigin || !(event.target instanceof Element) || event.target === host) return;

            const targets = targetsAt(event.target, event.clientX, event.clientY);
            const target = targets[event.altKey && targets.length > 1 ? 1 : 0];
            if (!target) return;

            event.preventDefault();
            event.stopImmediatePropagation();
            pinned = null;
            show(target);
            pulse();
            send({ type: 'select', ref: map.ref, path: target.path });
        },
        true,
    );

    addEventListener('scroll', () => current && requestAnimationFrame(position), { capture: true, passive: true });
    addEventListener('resize', () => current && requestAnimationFrame(position), { passive: true });

    addEventListener('message', (event: MessageEvent<ParentMessage>) => {
        if (event.source !== window.parent || event.data?.source !== SOURCE || event.data.version !== 1) return;

        if (event.data.type === 'init') {
            parentOrigin = event.origin;
            mount();
            return;
        }

        if (event.data.type === 'highlight' && event.origin === parentOrigin) {
            const element = event.data.path ? elementsFor(event.data.path)[0] : undefined;
            pinned = element && event.data.path ? { path: event.data.path, element } : null;
            if (pinned && event.data.reveal && !visibleRect(pinned.element, true)) {
                pinned.element.scrollIntoView({ block: 'center', behavior: reducedMotion.matches ? 'auto' : 'smooth' });
            }
            update();
        }
    });

    function send(message: Body<FrameMessage>): void {
        if (parentOrigin)
            window.parent.postMessage({ source: SOURCE, version: 1, ...message } satisfies FrameMessage, parentOrigin);
    }

    // Frameworks and morphing refreshes add content later; rescan once per frame.
    let rescan = 0;
    new MutationObserver((mutations) => {
        if (mutations.every((mutation) => mutation.attributeName === HOVER_ATTRIBUTE || host.contains(mutation.target)))
            return;
        rescan ||= requestAnimationFrame(() => {
            rescan = 0;
            scan();
            schedule();
        });
    }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });

    new ResizeObserver(() => current && requestAnimationFrame(position)).observe(document.documentElement);

    scan();

    const ready: FrameMessage = {
        source: SOURCE,
        version: 1,
        type: 'ready',
        ref: map.ref,
        paths: [...new Set([...[...marks.values(), ...links.values()].flat(), ...regionOf.keys()])],
    };
    // The CP answers from its own origin, which the overlay cannot know before.
    window.parent.postMessage(ready, '*');
}

function separator(): HTMLElement {
    const element = document.createElement('span');
    element.className = 'separator';
    element.setAttribute('aria-hidden', 'true');
    element.textContent = '›';
    return element;
}

function commonAncestor(elements: Element[]): Element {
    let ancestor = elements[0];
    for (const element of elements.slice(1)) {
        while (!ancestor.contains(element) && ancestor.parentElement) ancestor = ancestor.parentElement;
    }
    return ancestor;
}

/** The element's box clipped by its scroll containers and the viewport; null when nothing shows. */
function visibleRect(element: Element, fully = false): DOMRect | null {
    const rect = element.getBoundingClientRect();
    let { left, top, right, bottom } = rect;

    for (
        let parent = element.parentElement;
        parent && parent !== document.documentElement;
        parent = parent.parentElement
    ) {
        const style = getComputedStyle(parent);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const clip = parent.getBoundingClientRect();
        left = Math.max(left, clip.left);
        top = Math.max(top, clip.top);
        right = Math.min(right, clip.right);
        bottom = Math.min(bottom, clip.bottom);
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

const STYLES = `
    :host { all: initial; }
    .box, .chip { position: fixed; top: 0; left: 0; pointer-events: none; }
    .box {
        box-sizing: border-box;
        outline: 2px solid #3b82f6;
        box-shadow: 0 0 0 4px rgb(255 255 255 / 0.55), 0 0 0 5px rgb(15 23 42 / 0.35);
        background: rgb(59 130 246 / 0.06);
        transition: transform 90ms ease-out, width 90ms ease-out, height 90ms ease-out;
    }
    .box[data-kind='set'] { outline-style: dashed; background: rgb(59 130 246 / 0.03); }
    .chip {
        display: flex; gap: 0.35em; align-items: center;
        max-width: calc(100vw - 12px);
        padding: 3px 8px;
        border-radius: 6px;
        background: #0f172a;
        color: #f8fafc;
        box-shadow: 0 0 0 1px rgb(255 255 255 / 0.25), 0 4px 12px rgb(0 0 0 / 0.25);
        font: 500 12px/1.4 ui-sans-serif, system-ui, -apple-system, 'Segoe UI', sans-serif;
        letter-spacing: 0;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        transition: transform 90ms ease-out;
    }
    .chip .separator { opacity: 0.5; }
    .chip .current { font-weight: 650; }
    [hidden] { display: none !important; }
    @media (prefers-reduced-motion: reduce) { .box, .chip { transition: none; } }
`;

const map = JSON.parse(document.getElementById('better-live-preview-fields')?.textContent ?? 'null') as FieldMap | null;

if (map && window.parent !== window) start(map);
