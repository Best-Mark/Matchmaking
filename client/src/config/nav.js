// 导航唯一真相源：H5 底部 tabbar、抽屉与 PC 侧栏共用
// 业务角色仅 seeker(相亲者) / matchmaker(红娘)
export const NAV = [
  { path: '/discover', label: '发现', icon: '◎', iconKey: 'discover', tab: true, roles: ['seeker', 'matchmaker'] },
  { path: '/feed', label: '广场', icon: '◍', iconKey: 'feed', tab: true, roles: ['seeker', 'matchmaker'] },
  { path: '/arrangements', label: '约见', icon: '✦', iconKey: 'arrangements', tab: true, roles: ['seeker', 'matchmaker'] },
  { path: '/activities', label: '线下活动', icon: '❖', iconKey: 'activities', tab: false, roles: ['seeker', 'matchmaker'] },
  { path: '/rankings', label: '红娘榜', icon: '♛', iconKey: 'rankings', tab: false, roles: ['seeker', 'matchmaker'] },
  { path: '/me', label: '我的', icon: '◉', iconKey: 'me', tab: true, pcHidden: true, roles: ['seeker', 'matchmaker'] },
  { path: '/me/credits', label: '礼遇值明细', icon: '✧', iconKey: 'credits', tab: false, roles: ['seeker'] },
  { path: '/workbench', label: '红娘工作台', icon: '⚙', iconKey: 'workbench', tab: false, roles: ['matchmaker'] },
  { path: '/circle', label: '相亲团', icon: '◈', iconKey: 'circle', tab: false, roles: ['matchmaker'] },
  { path: '/earnings', label: '我的收益', icon: '◇', iconKey: 'earnings', tab: false, roles: ['seeker', 'matchmaker'] },
  { path: '/admin', label: '管理后台', icon: '▤', iconKey: 'admin', tab: false, roles: ['matchmaker'], adminOnly: true }
]

export function navForRole(user, tabOnly = false, desktop = false) {
  const guest = !user
  const role = user?.role || 'seeker'
  const isAdmin = !!user?.is_admin
  return NAV.filter(n => (!tabOnly || n.tab) && (!desktop || !n.pcHidden) && n.roles.includes(role) && (!n.adminOnly || isAdmin)
    && (n.path !== '/earnings' || user?.can_distribute)
    && (!guest || n.path !== '/arrangements'))
}
