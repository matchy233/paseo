import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import type { ComposerHeightResult } from "./height.types";

interface ComposerHeightArgs {
  contentRef: RefObject<HTMLElement | null>;
  minHeight: number;
  maxHeight: number;
  onRenderedLinesChange?: (lines: number) => void;
  presentationKey?: boolean;
}

/** Rendered content height, which the element's own box hides once it fills the composer. */
function contentHeight(source: HTMLElement): number {
  const range = source.ownerDocument.createRange();
  range.selectNodeContents(source);
  const style = window.getComputedStyle(source);
  return (
    range.getBoundingClientRect().height +
    parseFloat(style.paddingTop) +
    parseFloat(style.paddingBottom)
  );
}

export function useComposerHeight({
  contentRef,
  minHeight,
  maxHeight,
  onRenderedLinesChange,
  presentationKey,
}: ComposerHeightArgs): ComposerHeightResult {
  const [height, setHeight] = useState(minHeight);
  const heightRef = useRef(minHeight);
  const paramsRef = useRef({ minHeight, maxHeight, onRenderedLinesChange });
  paramsRef.current = { minHeight, maxHeight, onRenderedLinesChange };

  const setBoundedHeight = useCallback((nextHeight: number) => {
    const { minHeight: currentMin, maxHeight: currentMax } = paramsRef.current;
    const bounded = Math.max(currentMin, Math.min(currentMax, nextHeight));
    if (Math.abs(heightRef.current - bounded) < 1) return;
    heightRef.current = bounded;
    setHeight(bounded);
  }, []);

  const measure = useCallback(() => {
    const source = contentRef.current;
    if (!source || typeof window === "undefined" || source.clientWidth <= 0) return;
    const measured = Math.ceil(contentHeight(source));
    const lineHeight = parseFloat(window.getComputedStyle(source).lineHeight);
    if (lineHeight > 0) {
      paramsRef.current.onRenderedLinesChange?.(Math.max(1, Math.round(measured / lineHeight)));
    }
    setBoundedHeight(measured);
  }, [setBoundedHeight, contentRef]);

  useLayoutEffect(() => {
    measure();
  }, [maxHeight, minHeight, measure, presentationKey]);

  useEffect(() => {
    const source = contentRef.current;
    if (!source || typeof ResizeObserver === "undefined") return;
    let previousWidth: number | undefined;
    const observer = new ResizeObserver(([entry]) => {
      // Hint padding changes the width text wraps at even when clientWidth stays fixed.
      const nextWidth = entry.contentRect.width;
      if (nextWidth === previousWidth) return;
      previousWidth = nextWidth;
      measure();
    });
    observer.observe(source);
    // Owners report a replaced draft before the editor renders it, so follow the content itself.
    const mutations = new MutationObserver(measure);
    mutations.observe(source, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      mutations.disconnect();
    };
  }, [measure, contentRef, presentationKey]);

  const onTextChange = useCallback(() => measure(), [measure]);
  const reset = useCallback(() => setBoundedHeight(minHeight), [minHeight, setBoundedHeight]);
  const style = useMemo(() => ({ height, minHeight, maxHeight }), [height, maxHeight, minHeight]);

  return {
    mode: "measured",
    style,
    scrollEnabled: height >= maxHeight,
    onTextChange,
    reset,
  };
}
