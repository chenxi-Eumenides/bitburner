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
import { Settings } from "../Settings/Settings";
import { SnackbarEvents } from "../ui/React/Snackbar";
import { tryCommand } from "../mirror/actions";
import { formatDirectoryPath, formatServerFile, serverHasFile, validateNewFileInput } from "./fileManagerUtils";

function dialogPaperSx() {
  return {
    backgroundColor: Settings.theme.backgroundsecondary,
    border: `1px solid ${Settings.theme.welllight}`,
  } as const;
}

function cancelButtonSx() {
  return {
    color: Settings.theme.primary,
    backgroundColor: Settings.theme.button,
    borderColor: Settings.theme.welllight,
    "&:hover": { backgroundColor: Settings.theme.welllight, color: Settings.theme.primary },
  } as const;
}

function pathBoxSx() {
  return {
    p: 1.5,
    borderRadius: 1,
    backgroundColor: Settings.theme.well,
    border: `1px solid ${Settings.theme.welllight}`,
  } as const;
}

interface CreateFileDialogProps {
  hostname: string;
  directory: string;
  onClose: () => void;
  onCreated: () => void;
}

export function CreateFileDialog({
  hostname,
  directory,
  onClose,
  onCreated,
}: CreateFileDialogProps): React.ReactElement {
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [overwriteTarget, setOverwriteTarget] = useState<string | null>(null);

  function writeEmptyFile(filename: string): void {
    const result = tryCommand("file.write", { hostname, filename, content: "" });
    if (!result.ok) {
      SnackbarEvents.emit(result.error ?? `无法创建文件 ${filename}`, ToastVariant.ERROR, 5000);
      return;
    }
    onCreated();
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
      <Dialog open onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: dialogPaperSx() }}>
        <DialogTitle sx={{ color: Settings.theme.primary }}>覆盖文件</DialogTitle>
        <DialogContent dividers sx={{ borderColor: Settings.theme.welllight }}>
          <Typography variant="body2" sx={{ mb: 1.5, color: Settings.theme.secondary }}>
            目标位置已存在同名文件，是否覆盖？覆盖后文件内容将被清空。
          </Typography>
          <Box sx={pathBoxSx()}>
            <Typography
              variant="body2"
              sx={{ fontFamily: "monospace", wordBreak: "break-all", color: Settings.theme.primary }}
            >
              {formatServerFile(hostname, overwriteTarget)}
            </Typography>
          </Box>
        </DialogContent>
        <DialogActions>
          <Button sx={cancelButtonSx()} onClick={onClose}>
            取消
          </Button>
          <Button
            variant="contained"
            color="warning"
            onClick={() => writeEmptyFile(overwriteTarget)}
            sx={{
              backgroundColor: Settings.theme.warning,
              color: Settings.theme.black,
              border: `1px solid ${Settings.theme.welllight}`,
              "&:hover": { backgroundColor: Settings.theme.warninglight, color: Settings.theme.black },
            }}
          >
            覆盖并创建
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: dialogPaperSx() }}>
      <DialogTitle sx={{ color: Settings.theme.primary }}>新建文件</DialogTitle>
      <DialogContent dividers sx={{ borderColor: Settings.theme.welllight }}>
        <Box component="form" onSubmit={handleSubmit} id="file-manager-create-form">
          <Typography variant="body2" sx={{ mb: 1.5, color: Settings.theme.secondary }}>
            当前目录：
            <Box
              component="span"
              sx={{ fontFamily: "monospace", color: Settings.theme.primary, wordBreak: "break-all" }}
            >
              {formatDirectoryPath(hostname, directory)}
            </Box>
          </Typography>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label="文件名或路径"
            placeholder="例如 task.js、lib/utils.js 或 /scripts/a.js"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              if (error) setError("");
            }}
            error={!!error}
            helperText={
              error ||
              "以 / 开头从服务器根目录解析，否则相对当前目录；可用 / 分隔子目录；仅支持脚本（.js/.jsx/.ts/.tsx/.script）与文本（.txt/.json/.css/.bui）文件"
            }
            sx={{
              "& .MuiInputBase-root": {
                backgroundColor: Settings.theme.well,
                color: Settings.theme.primary,
              },
              "& .MuiInputBase-input::placeholder": {
                color: Settings.theme.secondary,
                opacity: 1,
              },
              "& .MuiFormLabel-root": {
                color: Settings.theme.secondary,
              },
              "& .MuiFormLabel-root.Mui-focused": {
                color: Settings.theme.primary,
              },
              "& .MuiFormLabel-root.Mui-error": {
                color: Settings.theme.errorlight,
              },
              "& .MuiInput-underline:before": {
                borderBottomColor: Settings.theme.welllight,
              },
              "& .MuiInput-underline:hover:before": {
                borderBottomColor: Settings.theme.primary,
              },
              "& .MuiInput-underline:after": {
                borderBottomColor: Settings.theme.primary,
              },
              "& .MuiInput-underline.Mui-error:after": {
                borderBottomColor: Settings.theme.errorlight,
              },
              "& .MuiFormHelperText-root": {
                color: Settings.theme.secondary,
              },
              "& .MuiFormHelperText-root.Mui-error": {
                color: Settings.theme.errorlight,
              },
            }}
          />
        </Box>
      </DialogContent>
      <DialogActions>
        <Button sx={cancelButtonSx()} onClick={onClose}>
          取消
        </Button>
        <Button
          type="submit"
          form="file-manager-create-form"
          variant="contained"
          startIcon={<AddIcon />}
          sx={{
            backgroundColor: Settings.theme.primary,
            color: Settings.theme.backgroundprimary,
            border: `1px solid ${Settings.theme.welllight}`,
            "&:hover": { backgroundColor: Settings.theme.primarylight, color: Settings.theme.backgroundprimary },
          }}
        >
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
    <Dialog open onClose={onClose} maxWidth="sm" fullWidth PaperProps={{ sx: dialogPaperSx() }}>
      <DialogTitle sx={{ color: Settings.theme.primary }}>删除文件</DialogTitle>
      <DialogContent dividers sx={{ borderColor: Settings.theme.welllight }}>
        <Typography variant="body2" sx={{ mb: 1.5, color: Settings.theme.warning }}>
          确定要删除以下文件吗？此操作无法撤销。
        </Typography>
        <Box sx={pathBoxSx()}>
          <Typography variant="body2" sx={{ mb: 0.5, color: Settings.theme.primary }}>
            文件：<strong>{name}</strong>
          </Typography>
          <Typography
            variant="body2"
            sx={{ fontFamily: "monospace", wordBreak: "break-all", color: Settings.theme.primary }}
          >
            位置：{formatServerFile(hostname, filename)}
          </Typography>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button sx={cancelButtonSx()} onClick={onClose}>
          取消
        </Button>
        <Button
          variant="contained"
          color="error"
          startIcon={<DeleteIcon />}
          onClick={handleDelete}
          sx={{
            backgroundColor: Settings.theme.error,
            color: Settings.theme.white,
            border: `1px solid ${Settings.theme.welllight}`,
            "&:hover": { backgroundColor: Settings.theme.errorlight, color: Settings.theme.black },
          }}
        >
          删除
        </Button>
      </DialogActions>
    </Dialog>
  );
}
