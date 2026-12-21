const fs = require('fs');

let path = './src/app/courses/[id]/page.tsx';
let content = fs.readFileSync(path, 'utf8');

// Read the file to understand the exact structure
console.log('File length:', content.length);

// We need to wrap the badges in a second div
// Let's find the position after the first div and insert the second div

// The first div ends after the done badge span
// Let's find 'doneSet.has(item.id) && (' and replace through the end of badges

// New structure for the entire Link content after the first div
const newContentAfterFirstDiv = `
                    <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-2.5 pr-5 md:pr-0 md:shrink-0">
                      {item.hasExam && (
                        <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">
                          {t("اختبار مطلوب", "Exam required")}
                        </span>
                      )}
                      {item.locked && <Lock size={14} className="text-gray-400" />}
                    <span className="text-base text-gray-400">{item.duration}</span>
                    {doneSet.has(item.id) && (
                      <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">
                        {t("مكتمل", "Done")}
                      </span>
                    )}
                    </div>`;

if (content.includes('{item.hasExam && (')) {
  console.log('Found the badges section pattern');
  // Find and replace
  const idx = content.indexOf('{item.hasExam && (');
  if (idx >= 0) {
    // Replace from {item.hasExam to the end of badges
    const endIdx = content.indexOf(')', content.indexOf('doneSet.has(item.id)')) + 1;
    // Actually let's just replace the specific badges section
    // Let's use a simpler approach - replace the entire Link row content
    
    // Let's just write the complete corrected file
    console.log('Will write complete file');
  }
}
fs.writeFileSync(path, content);
console.log('Script completed');