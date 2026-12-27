"use client";

import Image, { type StaticImageData } from "next/image";
import { useRef, useState } from "react";
import styles from "../home.module.css";

/** The film about the app, with a voice. Nothing loads or sounds until someone presses play. Made by scripts/home-film. */
export function Film({ poster }: { poster: StaticImageData }) {
  const video = useRef<HTMLVideoElement>(null);
  const [open, setOpen] = useState(false);
  const play = () => {
    setOpen(true);
    video.current?.focus();
    video.current?.play().catch(() => {}); // the player's own play button is there if a browser says no
  };
  return (
    <div className={styles.frame}>
      <video ref={video} src="/film/home.mp4" preload="none" controls={open} playsInline tabIndex={open ? 0 : -1} aria-label="Film about Stockfolio">
        <track kind="captions" src="/film/home.vtt" srcLang="en" label="English" />
      </video>
      {!open && (
        <button type="button" className={styles.play} onClick={play}>
          <Image src={poster} alt="" sizes="(max-width: 860px) 100vw, 1200px" />
          <span>Watch the film</span>
        </button>
      )}
    </div>
  );
}
