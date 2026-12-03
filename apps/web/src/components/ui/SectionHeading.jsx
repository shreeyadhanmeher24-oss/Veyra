export default function SectionHeading({ index, eyebrow, title, description, id }) {
  return (
    <div className="section-heading" id={id}>
      <div className="section-heading__index">{index}</div>
      <div className="section-heading__copy">
        <p className="eyebrow">{eyebrow}</p>
        <h2>{title}</h2>
        {description && <p className="section-heading__description">{description}</p>}
      </div>
    </div>
  )
}
