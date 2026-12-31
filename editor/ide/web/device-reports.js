import {tr} from './core.js'
import {panel} from './dialogs.js'
import {reportPanel} from './report-panel.js'

/** Keep the editor and the offline viewer on the same local report reader. */
export async function deviceReports(){
    const view=reportPanel()
    try{await panel(tr('游戏库设备报告','Game library device reports'),view.body,[],'evidence-dialog')}
    finally{view.close()}
}
