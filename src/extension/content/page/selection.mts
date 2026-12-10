export const getClosestElementId = (
  node: Element | null | undefined,
  acceptsId: (id: string) => boolean = () => true
) => {
  let current = node || null;

  while (current) {
    if (typeof current.id === 'string' && current.id && acceptsId(current.id)) {
      return current.id;
    }

    current = current.parentElement || null;
  }

  return '';
};
