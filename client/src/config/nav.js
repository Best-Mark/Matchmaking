// 导航唯一真相源：H5 底部 tabbar、抽屉与 PC 侧栏共用
export const NAV = [
  { path: '/discover', label: '发现', icon: '◎', tab: true, roles: ['user', 'matchmaker', 'admin'] },
  { path: '/feed', label: '广场', icon: '◍', tab: true, roles: ['user', 'matchmaker', 'admin'] },
  { path: '/chat', label: '消息', icon: '✉', tab: true, roles: ['user', 'matchmaker', 'admin'] },
  { path: '/me', label: '我的', icon: '◉', tab: true, roles: ['user', 'matchmaker', 'admin'] },
  { path: '/workbench', label: '红娘工作台', icon: '⚙', tab: false, roles: ['matchmaker', 'admin'] },
  { path: '/admin', label: '管理后台', icon: '▤', tab: false, roles: ['admin'] }
]

export function navForRole(role, tabOnly = false) {
  return NAV.filter(n => (!tabOnly || n.tab) && n.roles.includes(role || 'user'))
}
