import React from 'react';
import {
  getTransformCursorForTarget,
  getTransformHandlePositions,
  type SelectionTransformState,
  type TransformHandleId,
  type TransformHitTarget,
} from '../engine/selectionTransform';

interface SelectionTransformGizmoProps {
  transform: SelectionTransformState;
  zoom: number;
  canvasW: number;
  canvasH: number;
  hoveredTarget: TransformHitTarget;
  activeTarget: TransformHitTarget;
  onHoverTarget: (target: TransformHitTarget) => void;
  onStartHandleDrag: (target: TransformHandleId, e: React.PointerEvent<SVGElement>) => void;
}

const RESIZE_HANDLE_LABELS: Record<Exclude<TransformHandleId, 'rotate'>, string> = {
  nw: 'Resize top-left corner',
  n: 'Resize top edge',
  ne: 'Resize top-right corner',
  e: 'Resize right edge',
  se: 'Resize bottom-right corner',
  s: 'Resize bottom edge',
  sw: 'Resize bottom-left corner',
  w: 'Resize left edge',
};

const RESIZE_HANDLE_IDS: Array<Exclude<TransformHandleId, 'rotate'>> = [
  'nw',
  'n',
  'ne',
  'e',
  'se',
  's',
  'sw',
  'w',
];

export const SelectionTransformGizmo: React.FC<SelectionTransformGizmoProps> = ({
  transform,
  zoom,
  canvasW,
  canvasH,
  hoveredTarget,
  activeTarget,
  onHoverTarget,
  onStartHandleDrag,
}) => {
  const { corners, handles, rotateStemStart } = getTransformHandlePositions(transform, zoom);
  const polygonPoints = corners.map((c) => `${c.x * zoom},${c.y * zoom}`).join(' ');
  const isDragging = activeTarget !== null;

  return (
    <svg
      data-testid="selection-transform-gizmo"
      width={canvasW}
      height={canvasH}
      className="pointer-events-none absolute inset-0 z-20 overflow-visible select-none"
      aria-label="Selection transformation handles"
    >
      {/* Oriented Bounding Box double-contrast perimeter */}
      <polygon
        points={polygonPoints}
        fill="none"
        stroke="#0b0e14"
        strokeWidth={2.5}
        shapeRendering="geometricPrecision"
      />
      <polygon
        points={polygonPoints}
        fill="none"
        stroke="#a3e635"
        strokeWidth={1.25}
        shapeRendering="geometricPrecision"
      />

      {/* Rotation stem connecting top midpoint to rotation handle */}
      <line
        x1={rotateStemStart.x}
        y1={rotateStemStart.y}
        x2={handles.rotate.x}
        y2={handles.rotate.y}
        stroke="#0b0e14"
        strokeWidth={2.5}
      />
      <line
        x1={rotateStemStart.x}
        y1={rotateStemStart.y}
        x2={handles.rotate.x}
        y2={handles.rotate.y}
        stroke="#f8fafc"
        strokeWidth={1.25}
      />

      {/* 8 Square Corner & Edge Resize Handles */}
      {RESIZE_HANDLE_IDS.map((id) => {
        const pt = handles[id];
        const emphasized = hoveredTarget === id || activeTarget === id;
        const size = emphasized ? 10 : 8;
        const half = size / 2;
        return (
          <g key={id}>
            <rect
              x={pt.x - half}
              y={pt.y - half}
              width={size}
              height={size}
              fill={emphasized ? '#a3e635' : '#ffffff'}
              stroke="#0b0e14"
              strokeWidth={1.5}
              shapeRendering="crispEdges"
            />
            <rect
              x={pt.x - 8}
              y={pt.y - 8}
              width={16}
              height={16}
              fill="transparent"
              pointerEvents="all"
              data-transform-handle={id}
              aria-label={RESIZE_HANDLE_LABELS[id]}
              style={{ cursor: getTransformCursorForTarget(id, transform.angleDeg, isDragging) }}
              onPointerEnter={() => onHoverTarget(id)}
              onPointerLeave={() => {
                if (hoveredTarget === id) onHoverTarget(null);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartHandleDrag(id, e);
              }}
            />
          </g>
        );
      })}

      {/* External Rotation Handle */}
      {(() => {
        const pt = handles.rotate;
        const emphasized = hoveredTarget === 'rotate' || activeTarget === 'rotate';
        const size = emphasized ? 12 : 10;
        const half = size / 2;
        return (
          <g>
            <rect
              x={pt.x - half}
              y={pt.y - half}
              width={size}
              height={size}
              fill={emphasized ? '#a3e635' : '#f8fafc'}
              stroke="#0b0e14"
              strokeWidth={1.5}
              shapeRendering="crispEdges"
            />
            <rect
              x={pt.x - 2}
              y={pt.y - 2}
              width={4}
              height={4}
              fill="#0b0e14"
              shapeRendering="crispEdges"
            />
            <rect
              x={pt.x - 10}
              y={pt.y - 10}
              width={20}
              height={20}
              fill="transparent"
              pointerEvents="all"
              data-transform-handle="rotate"
              aria-label="Rotate selection"
              style={{
                cursor: getTransformCursorForTarget('rotate', transform.angleDeg, isDragging),
              }}
              onPointerEnter={() => onHoverTarget('rotate')}
              onPointerLeave={() => {
                if (hoveredTarget === 'rotate') onHoverTarget(null);
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onStartHandleDrag('rotate', e);
              }}
            />
          </g>
        );
      })()}

      {/* Live non-obscuring numeric indicator while actively transforming */}
      {activeTarget && (
        <g
          transform={`translate(${Math.round(handles.s.x)}, ${Math.round(handles.s.y + 18)})`}
        >
          <rect
            x={-44}
            y={-9}
            width={88}
            height={18}
            fill="#121417"
            stroke="#2b303a"
            strokeWidth={1}
          />
          <text
            x={0}
            y={3.5}
            textAnchor="middle"
            fill="#e8ecf2"
            fontSize={10}
            fontFamily="var(--font-mono), monospace"
          >
            {activeTarget === 'rotate'
              ? `${Math.round(transform.angleDeg * 10) / 10}°`
              : `${Math.round(transform.width)}×${Math.round(transform.height)} px`}
          </text>
        </g>
      )}
    </svg>
  );
};
