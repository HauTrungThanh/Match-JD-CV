// Data-only catalog. Adding aliases never requires changing the matching engine.
export const skillCatalog = {
  version: 'skills-2026-11-29-v1',
  skills: [
    { id: 'aws', label: 'AWS', category: 'cloud', aliases: ['AWS', 'Amazon Web Services', 'đám mây AWS'] },
    { id: 'react', label: 'React', category: 'frontend', aliases: ['React', 'React.js', 'ReactJS'] },
    { id: 'react-native', label: 'React Native', category: 'mobile', aliases: ['React Native'] },
    { id: 'javascript', label: 'JavaScript', category: 'language', aliases: ['JavaScript', 'JS', 'ECMAScript'] },
    { id: 'typescript', label: 'TypeScript', category: 'language', aliases: ['TypeScript'] },
    { id: 'kubernetes', label: 'Kubernetes', category: 'platform', aliases: ['Kubernetes', 'K8s'] },
    { id: 'postgresql', label: 'PostgreSQL', category: 'database', aliases: ['PostgreSQL', 'Postgres'] },
    { id: 'nodejs', label: 'Node.js', category: 'backend', aliases: ['Node.js', 'NodeJS'] },
    { id: 'python', label: 'Python', category: 'language', aliases: ['Python'] },
    { id: 'java', label: 'Java', category: 'language', aliases: ['Java'] },
    { id: 'csharp', label: 'C#', category: 'language', aliases: ['C#', 'C sharp'] },
    { id: 'cpp', label: 'C++', category: 'language', aliases: ['C++'] },
    { id: 'sql', label: 'SQL', category: 'database', aliases: ['SQL'] },
    { id: 'docker', label: 'Docker', category: 'platform', aliases: ['Docker'] },
    { id: 'terraform', label: 'Terraform', category: 'platform', aliases: ['Terraform'] },
    { id: 'git', label: 'Git', category: 'tool', aliases: ['Git'] },
    { id: 'html', label: 'HTML', category: 'frontend', aliases: ['HTML', 'HTML5'] },
    { id: 'css', label: 'CSS', category: 'frontend', aliases: ['CSS', 'CSS3'] },
    { id: 'redis', label: 'Redis', category: 'database', aliases: ['Redis'] },
    { id: 'mongodb', label: 'MongoDB', category: 'database', aliases: ['MongoDB'] },
  ],
  // Short/common words remain unknown; no inference from profession or job title.
  ambiguous: ['R', 'Go', 'TS', 'C', 'AI', 'ML'],
}
