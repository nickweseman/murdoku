const PATHS = {
  select: 'M6 3l12 9-5.5 1L15 19l-2.5 1-2.5-6-4 3.500z',
  wall: 'M4 20V8h9V4h7M4 20h.01M20 4h.01',
  erase: 'M9 19h11M5 14l8-9 6 5.500-7.500 8.500H9z M9 9.500l6 5.500',
  brush: 'M20 4L10.500 13.500M8 13c-3 0-3 4-5 5 4 2.500 8 1 8-2 0-1.500-1.200-3-3-3z',
  rectangle: 'M4 6h16v12H4z',
  undo: 'M8 5L4 9l4 4M4 9h10a5.500 5.500 0 010 11h-3',
  redo: 'M16 5l4 4-4 4M20 9H10a5.500 5.500 0 000 11h3',
  rotate: 'M19 5v5h-5M19 10a7.500 7.500 0 10.500 5',
  flip: 'M12 3v18M9 7L4 17h5zM15 7l5 10h-5z',
  duplicate: 'M9 9h11v11H9zM15 9V4H4v11h5',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  person: 'M12 11a3.500 3.500 0 100-7 3.500 3.500 0 000 7zM5 20c0-4 3-6 7-6s7 2 7 6',
  photo: 'M4 7h4l2-3h4l2 3h4v12H4zM12 16.500a3.500 3.500 0 100-7 3.500 3.500 0 000 7z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5',
  library: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
  export: 'M12 15V4M8 8l4-4 4 4M5 14v6h14v-6',
  archive: 'M3 5h18v4H3zM5 9v11h14V9M10 13h4',
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  star: 'M12 4l2.500 5.200 5.700 .700-4.200 3.900 1.100 5.600L12 16.700 6.900 19.400 8 13.800 3.800 9.900l5.700-.700z',
  starred:
    'M12 4l2.500 5.200 5.700 .700-4.200 3.900 1.100 5.600L12 16.700 6.900 19.400 8 13.800 3.800 9.900l5.700-.700z',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  mark: 'M6 19L12 5l6 14M8.500 14h7',
  strike: 'M7 19L12 6l5 13M9 14h6M4 19L20 6',
  cross: 'M6 6l12 12M18 6L6 18',
  place:
    'M12 21s-6-6-6-11a6 6 0 0112 0c0 5-6 11-6 11zM12 12.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  squares: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 17h6M17 14v6',
  symbols:
    'M8 4l4 7H4zM17 5a3 3 0 100 6 3 3 0 000-6M5 14h6v6H5zM17 13l1.300 2.700 2.700.400-2 2 .500 2.900-2.500-1.400-2.500 1.400.500-2.900-2-2 2.700-.400z',
  settings:
    'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5zM9 19.500a2.500 2.500 0 100-5 2.500 2.500 0 000 5z',
  help: 'M12 21a9 9 0 100-18 9 9 0 000 18zM9.500 9.500a2.500 2.500 0 113.500 2.300c-.7.300-1 .8-1 1.700M12 16.500h.01',
  print: 'M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z',
  new: 'M6 3h8l4 4v14H6zM12 10v7M8.500 13.500h7',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} fill={name === 'starred' ? 'currentColor' : undefined} />
    </svg>
  );
}
