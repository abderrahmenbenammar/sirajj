const fs = require('fs');

// Fix course page
let coursePath = 'E:\\siraj\\src\\app\\courses\\[id]\\page.tsx';
let courseContent = fs.readFileSync(coursePath, 'utf8');

// 1. Change the Link className
courseContent = courseContent.replace(
  /className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between md:gap-4 w-full overflow-hidden"/,
  'className="flex flex-col items-start gap-2.5 px-3.5 py-3.5 w-full md:flex-row md:items-center md:justify-between md:gap-4"'
);

// 2. Restructure the Link children into 2 rows
const oldChildren = '<span className="shrink-0 min-w-7 text-center text-base font-medium text-gray-400">{i + 1}</span>\n                    {getTypeIcon(item.type)}\n                    <div className="flex items-start gap-3 w-full md:flex-1 min-w-0">\n                      <div>\n                        <span className="flex-1 min-w-0 text-right font-medium text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors leading-relaxed break-words">\n                          {t(item.title, item.titleEn)}\n                        </span>\n                      </div>\n                    </div>\n                  {item.hasExam && (\n                        <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">\n                          {t("اختبار مطلوب", "Exam required")}\n                        </span>\n                      )}\n                      {item.locked && <Lock size={14} className="text-gray-400" />\n                    <span className="text-base text-gray-400">{item.duration}</span>\n                    {doneSet.has(item.id) && (\n                      <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">\n                        {t("مكتمل", "Done")}\n                      </span>\n                    )}';

const newChildren = '<div className="flex flex-col md:flex-row md:items-center gap-2.5">\n                      <span className="shrink-0 min-w-7 text-center text-base font-medium text-gray-400">{i + 1}</span>\n                      {getTypeIcon(item.type)}\n                      <div className="flex-1 min-w-0 text-right"><span className="font-medium text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors leading-relaxed break-words">{t(item.title, item.titleEn)}</span></div>\n                    </div>\n                    <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-2.5 pr-5 md:pr-0 md:shrink-0">\n                      {item.hasExam && (\n                        <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">\n                          {t("اختبار مطلوب", "Exam required")}\n                        </span>\n                      )}\n                      {item.locked && <Lock size={14} className="text-gray-400" />\n                    <span className="text-base text-gray-400">{item.duration}</span>\n                    {doneSet.has(item.id) && (\n                      <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">\n                        {t("مكتمل", "Done")}\n                      </span>\n                    )}\n                    </div>';

if (courseContent.includes(oldChildren)) {
  courseContent = courseContent.replace(oldChildren, newChildren);
  console.log('Course page children restructured');
} else {
  console.log('Old children pattern not found, trying alternative');
  // Try simpler: just update the span classes
  courseContent = courseContent.replace(/<span className="text-\[13px\] md:text-\[14px\] px-2\.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950\/30 text-amber-600 dark:text-amber-400">/g, '<span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">');
  courseContent = courseContent.replace(/<span className="text-\[13px\] md:text-\[14px\] px-2\.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950\/30 text-emerald-600 dark:text-emerald-400">/g, '<span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">');
  console.log('Used simpler class replacement');
}

fs.writeFileSync(coursePath, courseContent);
console.log('Course page fixed');

// Fix lesson sidebar
let lessonPath = 'E:\\siraj\\src\\app\\courses\\[id]\\lessons\\[lessonId]\\page.tsx';
let lessonContent = fs.readFileSync(lessonPath, 'utf8');

// 1. Change the Link className
lessonContent = lessonContent.replace(
  /className=\{`flex items-center gap-3 px-4 py-3 rounded-xl text-base transition-colors [^}]+\}`/,
  'className="flex flex-col items-start gap-2.5 px-3.5 py-3.5 rounded-xl text-base transition-colors md:flex-row md:items-center md:justify-between"'
);

// 2. Restructure the Link children
const oldLessonChildren = '<span className="shrink-0 min-w-7 text-center text-base font-medium">{i + 1}</span>\n                {getTypeIcon(item.type)}\n                <div className="flex items-start gap-3 w-full md:flex-1 min-w-0"><div><span className="flex-1 min-w-0 text-right font-medium text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors leading-relaxed break-words">{t(item.title, item.titleEn)}</span></div></div>\n                {item.hasExam && (\n                  <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">\n                    {t("اختبار مطلوب", "Exam required")}\n                  </span>\n                )}\n                {item.locked && <Lock size={14} className="text-gray-400 shrink-0" />\n                <span className="text-base text-gray-400">{item.duration}</span>';

const newLessonChildren = '<div className="flex flex-col items-start gap-2.5 px-3.5">\n                  <span className="shrink-0 min-w-7 text-center text-base font-medium">{i + 1}</span>\n                  {getTypeIcon(item.type)}\n                  <div className="flex-1 min-w-0 text-right"><span className="font-medium text-gray-900 dark:text-white group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors leading-relaxed break-words">{t(item.title, item.titleEn)}</span></div>\n                </div>\n                <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-2.5 pr-5 md:pr-0 md:shrink-0">\n                  {item.hasExam && (\n                    <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">\n                      {t("اختبار مطلوب", "Exam required")}\n                    </span>\n                  )}\n                  {item.locked && <Lock size={14} className="text-gray-400" />\n                <span className="text-base text-gray-400">{item.duration}</span>\n                </div>';

if (lessonContent.includes(oldLessonChildren)) {
  lessonContent = lessonContent.replace(oldLessonChildren, newLessonChildren);
  console.log('Lesson sidebar children restructured');
} else {
  console.log('Old lesson children pattern not found');
}

// Write back
fs.writeFileSync(lessonPath, lessonContent);
console.log('Lesson sidebar fixed');

console.log('All fixes applied!');