import { useEffect } from 'react';

// Scrub a paused video over the hero's scroll range; render between scroll events.
export default function useScrollVideo({ videoRef, heroRef, motionRef, reducedMotion }) {
  useEffect(() => {
    const video = videoRef.current;
    const hero = heroRef.current;
    const motion = motionRef.current;
    if (!video || !hero || !motion) return;

    video.pause();
    if (reducedMotion) {
      motion.style.transform = '';
      const reset = () => { video.currentTime = 0; };
      if (video.readyState >= 1) reset();
      video.addEventListener('loadedmetadata', reset);
      return () => video.removeEventListener('loadedmetadata', reset);
    }

    let frame = 0;
    let progress = 0;
    let target = 0;
    let start = 0;
    let distance = 1;
    let previousTime = 0;
    let disposed = false;
    const clamp = value => Math.min(1, Math.max(0, value));

    const render = now => {
      frame = 0;
      if (disposed) return;
      const elapsed = previousTime ? Math.min(now - previousTime, 64) : 16.67;
      previousTime = now;
      progress += (target - progress) * (1 - Math.exp(-elapsed / 85));
      if (Math.abs(target - progress) < 0.0002) progress = target;

      const end = Math.max(0, video.duration - 1 / 30);
      if (Number.isFinite(end) && video.readyState >= 1 && !video.seeking) {
        const time = progress * end;
        if (Math.abs(video.currentTime - time) > 1 / 60) video.currentTime = time;
      }
      motion.style.transform = `translate3d(0, ${progress * distance * 0.14}px, 0) scale(${1 + progress * 0.025})`;
      if (progress !== target) frame = requestAnimationFrame(render);
    };
    const schedule = () => {
      if (!frame && !disposed) {
        previousTime = 0;
        frame = requestAnimationFrame(render);
      }
    };
    const onScroll = () => {
      target = clamp((window.scrollY - start) / distance);
      schedule();
    };
    const measure = () => {
      const rect = hero.getBoundingClientRect();
      start = rect.top + window.scrollY;
      distance = Math.max(1, rect.height);
      onScroll();
    };
    const observer = new ResizeObserver(measure);
    observer.observe(hero);
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', measure, { passive: true });
    video.addEventListener('loadedmetadata', measure);
    video.addEventListener('seeked', schedule);
    measure();

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', measure);
      video.removeEventListener('loadedmetadata', measure);
      video.removeEventListener('seeked', schedule);
      motion.style.transform = '';
    };
  }, [videoRef, heroRef, motionRef, reducedMotion]);
}
