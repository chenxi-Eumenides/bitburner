import React, { useState } from "react";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import Box from "@mui/material/Box";
import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";

import { ToastVariant } from "@enums";
import { GetServer } from "../Server/AllServers";
import { SnackbarEvents } from "../ui/React/Snackbar";
import { tryCommand } from "../mirror/actions";
import { formatDirectoryPath, formatServerFile, serverHasFile, validateNewFileInput } from "./fileManagerUtils";

interface CreateFileDialogProps {
  hostname: string;
  directory: string;
  onClose: () => void;
}

export function CreateFileDialog({ hostname, directory, onClose }: CreateFileDialogProps): React.ReactElement {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [overwriteTarget, setOverwriteTarget] = useState<string | null>(null);

  function writeEmptyFile(filename: string): void {
    const result = tryCommand("file.write", { hostname, filename, content: "" });
    if (!result.ok) {
      SnackbarEvents.emit(result.error ?? `无法创建文件 ${filename}`, ToastVariant.ERROR, 5000);
      return;
    }
    onClose();
  }

  function handleSubmit(event: React.FormEvent): void {
    event.preventDefault();
    const validation = validateNewFileInput(input, directory);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    const server = GetServer(hostname);
    if (!server) {
      setError(`服务器 ${hostname} 不存在`);
      return;
    }
    if (serverHasFile(server, validation.filename)) {
      setError("");
      setOverwriteTarget(validation.filename);
      return;
    }
    writeEmptyFile(validation.filename);
  }

  if (overwriteTarget !== null) {
    return (
      <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
        <DialogTitle>覆盖文件</DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            目标位置已存在同名文件，是否覆盖？覆盖后文件内容将被清空。
          </Typography>
          <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: "action.hover" }}>
            <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all" }}>
              {formatServerFile(hostname, overwriteTarget)}
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>取消</Button>
          <Button variant="contained" color="warning" onClick={() => writeEmptyFile(overwriteTarget)}>
            覆盖并创建
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>新建文件</DialogTitle>
      <DialogContent dividers>
        <Box component="form" onSubmit={handleSubmit} id="file-manager-create-form">
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            当前目录：
            <Box component="span" sx={{ fontFamily: "monospace", color: "text.primary", wordBreak: "break-all" }}>
              {formatDirectoryPath(hostname, directory)}
            </Box>
          </Typography>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label="文件名或相对路径"
            placeholder="例如 task.js 或 lib/utils.js"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (error) setError("");
            }}
            error={!!error}
            helperText={
              error || "可用 / 分隔子目录；仅支持脚本（.js/.jsx/.ts/.tsx/.script）与文本（.txt/.json/.css）文件"
            }
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button type="submit" form="file-manager-create-form" variant="contained" startIcon={<AddIcon />}>
          创建
        </Button>
      </DialogActions>
    </Dialog>
  );
}

interface DeleteFileDialogProps {
  hostname: string;
  /** Full path on the server (no leading slash). */
  filename: string;
  name: string;
  onClose: () => void;
}

export function DeleteFileDialog({ hostname, filename, name, onClose }: DeleteFileDialogProps): React.ReactElement {
  function handleDelete(): void {
    const result = tryCommand("file.delete", { hostname, filename });
    if (!result.ok) {
      SnackbarEvents.emit(result.error ?? `无法删除文件 ${name}`, ToastVariant.ERROR, 5000);
      return;
    }
    onClose();
  }

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle>删除文件</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" sx={{ mb: 1.5 }}>
          确定要删除以下文件吗？此操作无法撤销。
        </Typography>
        <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: "action.hover" }}>
          <Typography variant="body2" sx={{ mb: 0.5 }}>
            文件：<strong>{name}</strong>
          </Typography>
          <Typography variant="body2" sx={{ fontFamily: "monospace", wordBreak: "break-all" }}>
            位置：{formatServerFile(hostname, filename)}
          </Typography>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>取消</Button>
        <Button variant="contained" color="error" startIcon={<DeleteIcon />} onClick={handleDelete}>
          删除
        </Button>
      </DialogActions>
    </Dialog>
  );
}
