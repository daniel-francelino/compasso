export const keepOpenOnToast = <E extends Event>(event: E): void => {
  const target = event.target;
  if (target instanceof Element && target.closest("[data-sonner-toaster]") !== null) {
    event.preventDefault();
  }
};
