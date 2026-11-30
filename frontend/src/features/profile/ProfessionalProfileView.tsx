import type { ProfessionalProfile } from '../../shared/model'

const month = (value: string) => /^(\d{4})-(0[1-9]|1[0-2])$/.test(value)
  ? `${value.slice(5)}/${value.slice(0, 4)}` : ''

export function ProfessionalProfileView({ profile }: { profile: ProfessionalProfile }) {
  return <div className="professional-profile-view">
    <section><h3>Kỹ năng</h3>
      {profile.skills.length ? <ul className="profile-skill-list">{profile.skills.map((skill) => <li key={skill}>{skill}</li>)}</ul> : <p className="profile-unfilled">Chưa cập nhật kỹ năng.</p>}</section>
    <section><h3>Kinh nghiệm làm việc</h3>
      {profile.experience.length ? <ul className="profile-entry-list">{profile.experience.map((row, index) => <li key={index}>
        <h4>{row.title}</h4>{row.company && <p>{row.company}</p>}
        {(row.startDate || row.endDate) && <p className="profile-entry-meta">{[month(row.startDate), month(row.endDate)].filter(Boolean).join(' – ')}</p>}
        {row.description && <p className="profile-entry-description">{row.description}</p>}
      </li>)}</ul> : <p className="profile-unfilled">Chưa cập nhật kinh nghiệm.</p>}</section>
    <section><h3>Học vấn</h3>
      {profile.education.length ? <ul className="profile-entry-list">{profile.education.map((row, index) => <li key={index}>
        <h4>{row.institution}</h4>{(row.degree || row.field) && <p>{[row.degree, row.field].filter(Boolean).join(' · ')}</p>}
        {row.graduationYear && <p className="profile-entry-meta">Năm tốt nghiệp: {row.graduationYear}</p>}
      </li>)}</ul> : <p className="profile-unfilled">Chưa cập nhật học vấn.</p>}</section>
    <section><h3>Chứng chỉ</h3>
      {profile.certifications.length ? <ul className="profile-entry-list">{profile.certifications.map((item) => <li key={item}>{item}</li>)}</ul> : <p className="profile-unfilled">Chưa cập nhật chứng chỉ.</p>}</section>
    <section><h3>Dự án</h3>
      {profile.projects.length ? <ul className="profile-entry-list">{profile.projects.map((row, index) => <li key={index}>
        <h4>{row.name}</h4>{row.description && <p className="profile-entry-description">{row.description}</p>}
      </li>)}</ul> : <p className="profile-unfilled">Chưa cập nhật dự án.</p>}</section>
    <section><h3>Ngoại ngữ</h3>
      {profile.languages.length ? <ul className="profile-entry-list">{profile.languages.map((row, index) => <li key={index}>
        <strong>{row.name}</strong>{row.proficiency && <span> · {row.proficiency}</span>}
      </li>)}</ul> : <p className="profile-unfilled">Chưa cập nhật ngoại ngữ.</p>}</section>
    <section><h3>Ưu tiên tìm việc</h3><dl className="profile-facts">
      <div><dt>Vị trí</dt><dd>{profile.preferences.titles.join(', ') || 'Chưa cập nhật'}</dd></div>
      <div><dt>Địa điểm</dt><dd>{profile.preferences.locations.join(', ') || 'Chưa cập nhật'}</dd></div>
      <div><dt>Hình thức làm việc</dt><dd>{profile.preferences.workModes.join(', ') || 'Chưa cập nhật'}</dd></div>
    </dl></section>
  </div>
}
