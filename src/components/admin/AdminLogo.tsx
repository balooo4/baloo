import { BalooMark } from '../BalooMark'

export function AdminLogo() {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '10px',
        padding: '8px 0',
      }}
    >
      <BalooMark width={44} height={44} style={{ color: '#C8A26A' }} />
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '4px',
        }}
      >
        <div
          style={{
            fontSize: '22px',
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
    </div>
  )
}
