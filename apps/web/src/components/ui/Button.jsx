import { ArrowUpRight } from 'lucide-react'

export default function Button({ children, variant = 'primary', icon = false, disabled = false, ...props }) {
  return (
    <button className={`button button--${variant}`} disabled={disabled} {...props}>
      <span>{children}</span>
      {icon && <ArrowUpRight aria-hidden="true" size={15} strokeWidth={1.8} />}
    </button>
  )
}
