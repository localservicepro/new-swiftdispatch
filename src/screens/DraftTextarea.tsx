import React, { useEffect, useRef, useState } from "react";
import { Textarea } from "../design-system/components.js";

/* A text field that is typed into locally and written once the typing pauses.

   The notes on the order panel wrote to the database on every keystroke, and
   the live channel echoed each write back a moment later. An echo carrying
   "Hello th" landing while the box already read "Hello this" put the field
   back three characters, and the next keystroke repeated the dance — the text
   "clears then refills letter by letter" on the change sheet (row 232).

   So: what is typed stays in the box. The record is written after a short
   pause and when the field is left, and while the field has focus nothing
   from outside is allowed to overwrite it. Closing the panel mid-sentence
   flushes what was typed rather than losing it. */
export default function DraftTextarea({
  value,
  onSave,
  delay = 700,
  ...rest
}: {
  value: string;
  onSave: (v: string) => void;
  delay?: number;
  [k: string]: any;
}) {
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const saved = useRef(value);
  const editing = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* Outside changes (another screen, another person) show through only while
     nobody here is typing. */
  useEffect(() => {
    saved.current = value;
    if (!editing.current && value !== draftRef.current) {
      draftRef.current = value;
      setDraft(value);
    }
  }, [value]);

  const flush = () => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (draftRef.current !== saved.current) {
      saved.current = draftRef.current;
      onSave(draftRef.current);
    }
  };

  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (v: any) => {
    const next: string = typeof v === "string" ? v : v.target.value;
    draftRef.current = next;
    setDraft(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, delay);
  };

  /* The design-system Textarea keeps its own focus handlers, so focus is
     watched from the wrapper, where the events still pass on their way up. */
  return (
    <div
      onFocusCapture={() => {
        editing.current = true;
      }}
      onBlurCapture={() => {
        editing.current = false;
        flush();
      }}
    >
      <Textarea {...rest} value={draft} onChange={change} />
    </div>
  );
}
