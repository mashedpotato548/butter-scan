<script lang="ts" module>
  const P: Record<string, string> = {
    back: 'M15 5l-7 7 7 7',
    close: 'M6 6l12 12M18 6L6 18',
    settings:
      'M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM19.4 13.5l1.6 1.2-1.8 3.1-1.9-.7a7.6 7.6 0 0 1-2 1.2l-.3 2h-3.6l-.3-2a7.6 7.6 0 0 1-2-1.2l-1.9.7-1.8-3.1 1.6-1.2a7.7 7.7 0 0 1 0-2.9L3.5 9.3l1.8-3.1 1.9.7a7.6 7.6 0 0 1 2-1.2l.3-2h3.6l.3 2a7.6 7.6 0 0 1 2 1.2l1.9-.7 1.8 3.1-1.6 1.2a7.7 7.7 0 0 1 0 2.9z',
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM20 20l-4.8-4.8',
    image: 'M4 5h16v14H4zM4 15.5l4.5-4.5 4 4 2.5-2.5L20 17.5M15.5 8.5h.01',
    file: 'M7 3h7l5 5v13H7zM14 3v5h5',
    pdf: 'M7 3h7l5 5v13H7zM14 3v5h5M9.5 13h5M9.5 16.5h5',
    id: 'M3.5 6h17v12h-17zM7 10.5a1.5 1.5 0 1 0 3 0 1.5 1.5 0 0 0-3 0zM6 15c.4-1.2 1.3-1.8 2.5-1.8s2.1.6 2.5 1.8M13.5 10h4M13.5 13h3',
    share: 'M12 15V3.5M8 7.5l4-4 4 4M5.5 11v9.5h13V11',
    crop: 'M6.5 3v14.5H21M3 6.5h14.5V21',
    filter: 'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6zM18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8zM5 15.5l.6 1.4 1.4.6-1.4.6L5 19.5l-.6-1.4-1.4-.6 1.4-.6z',
    rotate: 'M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4v4.5H15',
    sign: 'M3.5 18.5c2.5 0 3.5-6 5.5-6s1 4.5 3 4.5 2.2-2.5 3.6-2.5c1.1 0 1.4 1.6 2.4 1.6.7 0 1.3-.4 2.5-1.1M3.5 21h17',
    redact: 'M4 6.5h16M4 12h7M4 17.5h16M14 9.5h6v5h-6z',
    text: 'M5 6.5V5h14v1.5M12 5v14M9.5 19h5',
    pages: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    plus: 'M12 5v14M5 12h14',
    trash: 'M4.5 7h15M9.5 7V4.5h5V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5',
    check: 'M5 12.5l4.5 4.5L19 7.5',
    folder: 'M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.5l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5v9.3a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5z',
    more: 'M5.5 12h.01M12 12h.01M18.5 12h.01',
    flash: 'M13 3L5.5 13.5H12L11 21l7.5-10.5H12z',
    'flash-off': 'M13 3l-3 4.2M8.2 9.8L5.5 13.5H12L11 21l3.8-5.3M16.6 12.9l1.9-2.4H14M4 4l16 16',
    copy: 'M8.5 8.5h11v11h-11zM5 15.5H4.5v-11h11V5',
    lock: 'M6 10.5h12v10H6zM8.5 10.5V7.5a3.5 3.5 0 0 1 7 0v3',
    faceid:
      'M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16M9 9.5v1M15 9.5v1M12 9.5v3.5h-1M9.5 15.5c1.4 1.2 3.6 1.2 5 0',
    download: 'M12 3.5V15M8 11l4 4 4-4M5 20h14',
    merge: 'M7 4v4.5a4 4 0 0 0 4 4h2a4 4 0 0 1 4 4V20M17 4v4.5a4 4 0 0 1-4 4M14 17l3 3 3-3',
    chevron: 'M9.5 6l6 6-6 6',
    edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
    grid: 'M4 4h16v16H4zM4 12h16M12 4v16',
    select: 'M5 12.5l4 4L19 6.5M4 4h.01',
    auto: 'M4 12a8 8 0 1 0 16 0 8 8 0 0 0-16 0zM8.5 15.5l3.5-8 3.5 8M9.8 12.8h4.4',
    eye: 'M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
    sparkle: 'M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5L18 18M6 18l2.5-2.5M15.5 8.5L18 6',
    undo: 'M9 7L4.5 11.5 9 16M5 11.5h9.5a5 5 0 0 1 0 10H11',
    upload: 'M12 15.5V4M8 8l4-4 4 4M5 14v6h14v-6',
    viewfinder: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M7 12h10',
    arrow: 'M5 12h13M13 6l6 6-6 6',
    sheetplus: 'M7 3h7l5 5v13H7zM14 3v5h5M13 11v6M10 14h6',
  }
  export type IconName = keyof typeof P
</script>

<script lang="ts">
  let { name, size = 24, stroke = 1.75 }: { name: string; size?: number; stroke?: number } = $props()
</script>

<svg
  width={size}
  height={size}
  viewBox="0 0 24 24"
  fill="none"
  stroke="currentColor"
  stroke-width={stroke}
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  <path d={P[name] ?? ''} />
</svg>
