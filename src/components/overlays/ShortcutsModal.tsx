import { BookOpen, Keyboard, SlidersHorizontal, X } from "lucide-react";
import type { ShortcutSettings } from "../../types/workspace";
import type { Translator } from "../../lib/i18n";
import { Modal } from "./Modal";

export interface ShortcutsModalProps {
  shortcuts: ShortcutSettings;
  onOpenShortcutSettings: () => void;
  onOpenManual?: () => void;
  onClose: () => void;
  t: Translator;
}

interface ShortcutRow {
  label: string;
  keys: string[];
}

interface ShortcutGroup {
  title: string;
  rows: ShortcutRow[];
}

export function ShortcutsModal({
  shortcuts,
  onOpenShortcutSettings,
  onOpenManual,
  onClose,
  t,
}: ShortcutsModalProps) {
  const groups: ShortcutGroup[] = [
    {
      title: "文件与标签页",
      rows: [
        { label: "保存当前文档", keys: ["Ctrl+S"] },
        { label: "关闭当前标签页", keys: ["Ctrl+W"] },
        { label: "恢复已关闭标签页", keys: ["Ctrl+Shift+T"] },
        { label: "轮换切换标签页", keys: ["Ctrl+Tab", "Ctrl+Shift+Tab"] },
        { label: "直达第 1–9 个标签页", keys: ["Ctrl+1–9"] },
        { label: "开启 / 退出分页对比", keys: ["Ctrl+\\"] },
        { label: "中键快速关闭标签页", keys: [t("鼠标中键")] },
      ],
    },
    {
      title: "搜索与替换",
      rows: [
        { label: "打开命令面板", keys: ["Ctrl+Shift+P"] },
        { label: "快速切换文件", keys: ["Ctrl+P"] },
        { label: "跳转到指定行", keys: ["Ctrl+G"] },
        { label: "搜索当前文件", keys: [shortcuts.find || t("未设置")] },
        { label: "查找与替换", keys: ["Ctrl+H"] },
        { label: "搜索当前项目", keys: [shortcuts.projectFind || t("未设置")] },
        { label: "上 / 下一处匹配", keys: ["Shift+Enter", "Enter"] },
      ],
    },
    {
      title: "阅读与视图",
      rows: [
        { label: "专注模式", keys: ["F11"] },
        { label: "切换自动换行", keys: ["Alt+Z"] },
        { label: "放大 / 缩小正文", keys: ["Ctrl+=", "Ctrl+-", t("Ctrl+滚轮")] },
        { label: "恢复默认缩放", keys: ["Ctrl+0"] },
        { label: "展开 / 收起侧边栏", keys: ["Ctrl+B"] },
        { label: "打开偏好设置", keys: ["Ctrl+,"] },
        { label: "快捷键速查", keys: ["Ctrl+/"] },
      ],
    },
    {
      title: "侧边栏文件树",
      rows: [
        { label: "上下移动焦点", keys: ["↑", "↓"] },
        { label: "展开 / 折叠文件夹", keys: ["→", "←"] },
        { label: "打开文件或切换目录", keys: ["Enter"] },
        { label: "重命名当前项", keys: ["F2"] },
        { label: "移至系统回收站", keys: ["Delete"] },
      ],
    },
    {
      title: "Markdown 写作",
      rows: [
        { label: "加粗 / 斜体 / 插入链接", keys: ["Ctrl+B", "Ctrl+I", "Ctrl+K"] },
        { label: "缩进 / 取消缩进", keys: ["Tab", "Shift+Tab"] },
        { label: "自动续写列表 / 粘贴截图保存", keys: ["Enter", "Ctrl+V"] },
      ],
    },
    {
      title: "纯文本与日志工作台",
      rows: [
        { label: "添加下一处相同选区（多光标）", keys: ["Ctrl+D"] },
        { label: "切换当前行书签", keys: ["Ctrl+F2"] },
        { label: "上 / 下一个书签", keys: ["Shift+F2", "F2"] },
      ],
    },
  ];

  return (
    <Modal onClose={onClose}>
      <div
        className="shortcuts-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={t("快捷键速查")}
      >
        <div className="shortcuts-header">
          <div className="shortcuts-title-wrap">
            <span className="shortcuts-title-icon">
              <Keyboard size={16} strokeWidth={1.9} />
            </span>
            <div>
              <h2>{t("快捷键速查")}</h2>
              <p>{t("随时按 Ctrl+/ 呼出或关闭此面板")}</p>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn"
            title={t("关闭")}
            aria-label={t("关闭")}
            onClick={onClose}
          >
            <X size={16} strokeWidth={1.9} />
          </button>
        </div>

        <div className="shortcuts-grid">
          {groups.map((group) => (
            <section key={group.title} className="shortcuts-group">
              <h3 className="shortcuts-group-title">{t(group.title)}</h3>
              <ul className="shortcuts-list">
                {group.rows.map((row) => (
                  <li key={row.label} className="shortcuts-item">
                    <span className="shortcuts-label">{t(row.label)}</span>
                    <span className="shortcuts-keys">
                      {row.keys.map((key) => (
                        <kbd key={key} className="keycap">
                          {key}
                        </kbd>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="shortcuts-footer">
          <div className="shortcuts-footer-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onClose();
                onOpenShortcutSettings();
              }}
            >
              <SlidersHorizontal size={13} strokeWidth={1.9} />
              <span>{t("自定义搜索快捷键…")}</span>
            </button>
            {onOpenManual && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  onClose();
                  onOpenManual();
                }}
              >
                <BookOpen size={13} strokeWidth={1.9} />
                <span>{t("查看操作手册")}</span>
              </button>
            )}
          </div>
          <span className="shortcuts-footer-hint">
            <kbd className="keycap">Esc</kbd> {t("关闭")}
          </span>
        </div>
      </div>
    </Modal>
  );
}
