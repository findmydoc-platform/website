import * as React from 'react'

export function PayloadAdminBar(props) {
  const { onAuthChange, onPreviewExit, logo } = props

  const signIn = React.useCallback(
    (bar) => {
      if (bar) onAuthChange?.({ id: 'user-1', email: 'test@example.com' })
    },
    [onAuthChange],
  )

  return React.createElement(
    'div',
    { className: 'flex items-center gap-2', ref: signIn },
    React.createElement('div', null, logo),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => onAuthChange?.({ id: 'user-1', email: 'test@example.com' }),
      },
      'Log in',
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => onAuthChange?.(null),
      },
      'Log out',
    ),
    React.createElement(
      'button',
      {
        type: 'button',
        onClick: () => onPreviewExit?.(),
      },
      'Exit preview',
    ),
  )
}
