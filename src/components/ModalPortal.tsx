import React from 'react';
import { createPortal } from 'react-dom';

interface ModalPortalProps {
  children: React.ReactNode;
  zIndexClass?: string;
  backdropClassName?: string;
}

/**
 * Renders modal overlays directly into document.body via React Portal so
 * `position: fixed` is always anchored to the live viewport rather than any
 * scrolled or CSS-transformed ancestor container.
 */
export const ModalPortal: React.FC<ModalPortalProps> = ({
  children,
  zIndexClass = 'z-[80]',
  backdropClassName = 'bg-black/80 backdrop-blur-sm',
}) => {
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`motion-backdrop fixed inset-0 ${zIndexClass} flex items-center justify-center overflow-y-auto p-4 ${backdropClassName}`}
    >
      {children}
    </div>,
    document.body
  );
};
