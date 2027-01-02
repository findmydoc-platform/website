import React from 'react'

type AdminNavIconProps = Record<string, unknown>

const AdminNavIcon: React.FC<AdminNavIconProps> = () => {
  return (
    <img
      alt="findmydoc icon"
      src="/fmd-icon-1-white.png"
      width={18}
      height={18}
      loading="eager"
      decoding="async"
      style={{
        display: 'block',
        width: '18px',
        height: '18px',
        objectFit: 'contain',
      }}
    />
  )
}

export default AdminNavIcon
