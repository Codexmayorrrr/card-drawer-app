import React, { useRef } from 'react';

interface CardTiltProps {
  frozen: boolean;
  children: React.ReactNode;
  className?: string;
}

export const CardTilt: React.FC<CardTiltProps> = ({ frozen, children, className = '' }) => {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  
  // Keep track of the frozen prop using a ref to prevent stale closures.
  const frozenRef = useRef(frozen);
  frozenRef.current = frozen;

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }

    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    const rect = wrapper.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    // Calculate normalized pointer position: px, py from -0.5 to 0.5
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;

    // Dampen if frozen
    const maxAngle = frozenRef.current ? 1.5 : 12.0;

    const rx = -py * 2.0 * maxAngle;
    const ry = px * 2.0 * maxAngle;

    wrapper.style.setProperty('--tilt-rx', `${rx}deg`);
    wrapper.style.setProperty('--tilt-ry', `${ry}deg`);
    
    // Set transition speed to fast for tracking the mouse/touch cursor
    if (cardRef.current) {
      cardRef.current.style.transition = 'transform 400ms cubic-bezier(0.22, 1, 0.36, 1)';
    }
  };

  const handlePointerLeave = () => {
    const wrapper = wrapperRef.current;
    if (!wrapper) return;

    wrapper.style.setProperty('--tilt-rx', '0deg');
    wrapper.style.setProperty('--tilt-ry', '0deg');

    // Set transition speed to slow for returning to the default state smoothly
    if (cardRef.current) {
      cardRef.current.style.transition = 'transform 1000ms cubic-bezier(0.22, 1, 0.36, 1)';
    }
  };

  return (
    <div
      ref={wrapperRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={className}
      style={{ touchAction: 'none', position: 'relative', userSelect: 'none', WebkitUserSelect: 'none' } as React.CSSProperties}
    >
      <div
        ref={cardRef}
        style={{
          transform: 'perspective(1000px) rotateX(var(--tilt-rx, 0deg)) rotateY(var(--tilt-ry, 0deg))',
          transformStyle: 'preserve-3d',
          willChange: 'transform',
          transition: 'transform 1000ms cubic-bezier(0.22, 1, 0.36, 1)'
        }}
      >
        {children}
      </div>
    </div>
  );
};
