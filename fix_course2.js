const fs = require('fs');

let path = './src/app/courses/[id]/page.tsx';
let content = fs.readFileSync(path, 'utf8');

// Read the current structure to understand exactly what needs to change
// The badges need to be wrapped in a second div with class "flex flex-col md:flex-row md:items-center md:justify-end gap-2.5 pr-5 md:pr-0 md:shrink-0"

console.log('File size:', content.length);

// Let's find the exact position of the badges and wrap them
// The badges start after the first div closes (after line 208's closing div)

// Let's use a regex approach to wrap the badges
// Pattern: find {item.hasExam && ( ... )} followed by {item.locked && ...} etc and wrap in div

// Actually, let's just directly modify the content by finding the specific markers
// and inserting the second div wrapper.

// Find the position after the first div (after </div> on line 208)
const firstDivEnd = content.indexOf('                    </div>\n                      {item.hasExam && (');
// Find the position after the done badge span
const doneBadgeEnd = content.indexOf('                        </span>\n                    )}');

// Get the middle section (badges without wrapper)
const middle = content.substring(firstDivEnd, doneBadgeEnd + 30);

// Create the wrapped version
const wrappedBadges = '                    <div className="flex flex-col md:flex-row md:items-center md:justify-end gap-2.5 pr-5 md:pr-0 md:shrink-0">\n                      {item.hasExam && (\n                        <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">\n                          {t("اختبار مطلوب", "Exam required")}\n                        </span>\n                      )}\n                      {item.locked && <Lock size={14} className="text-gray-400" />\n                    <span className="text-base text-gray-400">{item.duration}</span>\n                    {doneSet.has(item.id) && (\n                      <span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">\n                        {t("مكتمل", "Done")}\n                      </span>\n                    )}\n                    </div>';

console.log('Middle section length:', middle.length);
console.log('Wrapped badges length:', wrappedBadges.length);

// Replace
if (content.includes('                    </div>\n                      {item.hasExam && (')) {
  content = content.replace(
    '                    </div>\n                      {item.hasExam && (',
    wrappedBadges
  );
  console.log('Replaced successfully');
} else {
  console.log('Pattern not found, trying alternative');
  // Fallback: just update the span classes
  content = content.replace(
    /<span className="text-\[13px\] md:text-\[14px\] px-2\.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950\/30 text-amber-600 dark:text-amber-400">/g,
    '<span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400">'
  );
  content = content.replace(
    /<span className="text-\[13px\] md:text-\[14px\] px-2\.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950\/30 text-emerald-600 dark:text-emerald-400">/g,
    '<span className="text-[13px] md:text-[14px] px-2.5 py-1 whitespace-nowrap rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">'
  );
  console.log('Used fallback class replacement');
}

fs.writeFileSync(path, content);
console.log('Script done');