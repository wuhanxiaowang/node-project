'use client';

import { ImagePlus, Loader2, X } from 'lucide-react';
import { useRef, useState } from 'react';
import SafeImage from '@/components/SafeImage';
import { compressImageFile } from '@/lib/image-compress';

interface ImageUploadProps {
  value: string | null;
  onChange: (path: string | null) => void;
}

export default function ImageUpload({ value, onChange }: ImageUploadProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [dragover, setDragover] = useState(false);

  const handleUpload = async (file: File) => {
    if (!file.type.startsWith('image/')) return;

    setUploading(true);
    try {
      // 上传前压缩为 WebP（长边 ≤1600px），避免手机原图几 MB 直接进存储
      const uploadFile = await compressImageFile(file);
      const formData = new FormData();
      formData.append('file', uploadFile, uploadFile.name);
      const res = await fetch('/api/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (data.imagePath) {
        onChange(data.imagePath);
      }
    } catch (err) {
      console.error('Upload failed:', err);
    } finally {
      setUploading(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragover(false);
    const file = e.dataTransfer.files[0];
    if (file) handleUpload(file);
  };

  return (
    <div>
      <label className="block text-sm font-medium text-muted mb-2">菜谱图片</label>
      <div
        className={`relative rounded-xl overflow-hidden border-2 border-dashed transition-colors ${
          dragover
            ? 'border-primary bg-primary/5'
            : 'border-border hover:border-primary/30'
        }`}
        onDragOver={(e) => {
          e.preventDefault();
          setDragover(true);
        }}
        onDragLeave={() => setDragover(false)}
        onDrop={handleDrop}
      >
        {value ? (
          <div className="relative aspect-[16/9]">
            <SafeImage src={value} alt="Preview" className="w-full h-full object-cover" />
            <button
              type="button"
              onClick={() => onChange(null)}
              className="absolute top-3 right-3 w-8 h-8 rounded-full bg-black/60 flex items-center justify-center hover:bg-red-500/80 transition-colors"
            >
              <X className="w-4 h-4 text-white" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            disabled={uploading}
            className="w-full aspect-[16/9] flex flex-col items-center justify-center gap-3 text-muted hover:text-primary transition-colors"
          >
            {uploading ? (
              <>
                <Loader2 className="w-10 h-10 animate-spin" />
                <span className="text-sm">上传中...</span>
              </>
            ) : (
              <>
                <ImagePlus className="w-10 h-10" />
                <span className="text-sm">点击或拖拽上传图片</span>
                <span className="text-xs text-muted/50">
                  JPG / PNG / WebP，最大 10MB，上传前自动压缩
                </span>
              </>
            )}
          </button>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleUpload(file);
        }}
      />
    </div>
  );
}
