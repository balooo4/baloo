export function AdminLogo() {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '4px',
        padding: '8px 0',
      }}
    >
      <div
        style={{
          fontSize: '24px',
          fontWeight: 800,
          letterSpacing: '0.24em',
          color: 'var(--theme-text, #F5F5F7)',
          lineHeight: 1.1,
        }}
      >
        BALOO BARBERS
      </div>
      <div
        style={{
          fontSize: '11px',
          fontWeight: 600,
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
          color: '#C8A26A',
        }}
      >
        Панель керування
      </div>
    </div>
  )
}
