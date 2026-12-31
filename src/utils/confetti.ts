interface ConfettiInstance {
  addConfetti(options?: { confettiNumber?: number }): void;
}

let confettiPromise: Promise<ConfettiInstance | null> | null = null;

export function fireWinConfetti(): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  confettiPromise ??= import('js-confetti')
    .then(({ default: JsConfetti }) => new JsConfetti())
    .catch(() => null);
  void confettiPromise.then((instance) => {
    instance?.addConfetti({ confettiNumber: 500 });
  });
}
