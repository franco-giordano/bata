import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import type { BarRange } from "../lib/music/song";

const holdDelay = 350;
const moveThreshold = 8;

interface Gesture {
  id: number;
  touch: boolean;
  first: number;
  last: number;
  startX: number;
  startY: number;
  x: number;
  y: number;
  selecting: boolean;
  hold?: ReturnType<typeof setTimeout>;
  frame?: number;
}

function measureAt(element: Element | null, viewport: HTMLDivElement) {
  const measure = element?.closest<HTMLElement>("[data-measure]");
  if (measure && viewport.contains(measure)) return Number(measure.dataset.measure) - 1;
}

function orderedRange(first: number, last: number): BarRange {
  return { first: Math.min(first, last), last: Math.max(first, last) };
}

export function useScoreSelection(
  viewport: RefObject<HTMLDivElement | null>, enabled: boolean,
  activateBar: (bar: number, extend: boolean) => void, selectRange: (range: BarRange) => void,
) {
  const gesture = useRef<Gesture>(undefined);
  const [preview, setPreview] = useState<BarRange>();

  useEffect(() => {
    const element = viewport.current;
    if (!enabled || !element) return;
    // Suppress native scrolling after the hold. Before it, leave the usual swipe behavior in place.
    function preventScroll(event: TouchEvent) {
      if (gesture.current?.selecting && event.cancelable) event.preventDefault();
    }
    element.addEventListener("touchmove", preventScroll, { passive: false });
    return () => {
      element.removeEventListener("touchmove", preventScroll);
      cancelGesture();
    };
  }, [enabled, viewport]);

  function cancelGesture() {
    const drag = gesture.current;
    if (!drag) return;
    clearTimeout(drag.hold);
    if (drag.frame !== undefined) cancelAnimationFrame(drag.frame);
    gesture.current = undefined;
    if (drag.selecting) setPreview(undefined);
  }

  function updatePreview(drag: Gesture, element: HTMLDivElement) {
    const { top, bottom } = element.getBoundingClientRect();
    const y = Math.max(top + 1, Math.min(bottom - 1, drag.y));
    const bar = measureAt(document.elementFromPoint(drag.x, y), element);
    if (bar === undefined || bar === drag.last) return;
    drag.last = bar;
    setPreview(orderedRange(drag.first, bar));
  }

  function scrollWhileDragging(drag: Gesture, element: HTMLDivElement) {
    const { top, bottom } = element.getBoundingClientRect();
    const edge = 38;
    const distance = Math.max(0, drag.y - bottom + edge) - Math.max(0, top + edge - drag.y);
    if (distance) {
      element.scrollTop += Math.sign(distance) * Math.min(16, Math.ceil(Math.abs(distance) / 4));
      updatePreview(drag, element);
    }
    drag.frame = requestAnimationFrame(() => scrollWhileDragging(drag, element));
  }

  const handlers = {
    onPointerDown(event: PointerEvent<HTMLDivElement>) {
      if (!enabled || !event.isPrimary || event.button !== 0 || !(event.target instanceof Element)) return;
      const first = measureAt(event.target, event.currentTarget);
      if (first === undefined) return;
      const { clientX: x, clientY: y, pointerId: id } = event;
      const drag: Gesture = { id, touch: event.pointerType === "touch", first, last: first,
        startX: x, startY: y, x, y, selecting: false };
      gesture.current = drag;
      event.currentTarget.setPointerCapture(id);
      if (drag.touch) drag.hold = setTimeout(() => {
        drag.selecting = true;
        setPreview(orderedRange(first, first));
      }, holdDelay);
    },
    onPointerMove(event: PointerEvent<HTMLDivElement>) {
      const drag = gesture.current;
      if (!drag || drag.id !== event.pointerId) return;
      drag.x = event.clientX;
      drag.y = event.clientY;
      const moved = Math.hypot(drag.x - drag.startX, drag.y - drag.startY) >= moveThreshold;
      if (!drag.selecting && moved) {
        if (drag.touch) return cancelGesture();
        drag.selecting = true;
        setPreview(orderedRange(drag.first, drag.first));
      }
      if (!drag.selecting) return;
      const element = event.currentTarget;
      updatePreview(drag, element);
      if (moved && drag.frame === undefined) scrollWhileDragging(drag, element);
    },
    onPointerUp(event: PointerEvent<HTMLDivElement>) {
      const drag = gesture.current;
      if (!drag || drag.id !== event.pointerId) return;
      cancelGesture();
      if (drag.selecting) selectRange(orderedRange(drag.first, drag.last));
      else activateBar(drag.first, event.shiftKey);
    },
    onLostPointerCapture(event: PointerEvent<HTMLDivElement>) {
      if (gesture.current?.id === event.pointerId) cancelGesture();
    },
  };

  return { handlers, preview, gesture };
}
