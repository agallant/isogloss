import { useEffect, useRef } from 'preact/hooks';

export function About({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog ref={dialog} class="dialog" aria-labelledby="about-title" onClose={onClose}>
      <h2 id="about-title">About Isogloss</h2>
      <p>
        An <em>isogloss</em> is a line on a map: on one side people say a word one way, on the
        other side another way.
      </p>
      <p>
        This app grows worlds where such lines appear by themselves. So far it charts the land;
        the people, and what they speak, arrive next.
      </p>
      <p class="fine">
        Everything runs on this device. Build {__BUILD_LABEL__} · {__BUILD_SHA__.slice(0, 7)}
      </p>
      <form method="dialog">
        <button type="submit" class="btn primary">
          Close
        </button>
      </form>
    </dialog>
  );
}
