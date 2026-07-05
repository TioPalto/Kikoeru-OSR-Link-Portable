const fs = require('fs');
const path = require('path');
const { orderBy } = require('natural-orderby');

const supportedMediaExtList = ['.mp3', '.ogg', '.opus', '.wav', '.aac', '.flac', '.webm', '.mp4', '.m4a', '.mka'];
const supportedSubtitleExtList = ['.lrc', '.srt', '.ass', '.vtt'];
const supportedImageExtList = ['.jpg', '.jpeg', '.png', '.webp'];

const walk = async (dir) => {
  const entries = await fs.promises.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...await walk(fullPath));
    else files.push(fullPath);
  }
  return files;
};

const getTrackList = async function (id, dir, readMemo) {
  const files = await walk(dir);
  const filteredFiles = files.filter((file) => {
    const ext = path.extname(file).toLowerCase();
    return supportedMediaExtList.includes(ext)
      || supportedSubtitleExtList.includes(ext)
      || supportedImageExtList.includes(ext)
      || ext === '.txt'
      || ext === '.pdf';
  });

  const sortedFiles = orderBy(filteredFiles.map((file) => {
    const shortFilePath = path.relative(dir, file);
    const dirName = path.dirname(shortFilePath);
    return {
      title: path.basename(file),
      subtitle: dirName === '.' ? null : dirName,
      ext: path.extname(file).toLowerCase(),
      shortFilePath
    };
  }), [(v) => v.subtitle || '', (v) => v.title, (v) => v.ext]);

  const durationMemo = (readMemo && readMemo.duration) || {};
  return sortedFiles.map((file, index) => {
    const track = {
      title: file.title,
      subtitle: file.subtitle,
      hash: `${id}/${index}`,
      ext: file.ext
    };
    if (supportedMediaExtList.includes(file.ext) && durationMemo[file.shortFilePath] !== undefined) {
      track.duration = durationMemo[file.shortFilePath];
    }
    return track;
  });
};

module.exports = { getTrackList };