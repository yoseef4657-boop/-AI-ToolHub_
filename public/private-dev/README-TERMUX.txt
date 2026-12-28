Add Cat AI — Private Developer Server (Termux Guide)
======================================================

الملفات الموجودة:
1) index.html  -> خادم المستخدمين العام (Port 8000) — بحث فقط بدون أي لوحة تحكم أو إعدادات.
2) admin.html  -> خادم المطور الخاص (Port 8001) — كلمة المرور: addcat123

طريقة التشغيل على Termux:
-------------------------
1. ضع الملفين في مجلدين منفصلين حتى لا يظهر admin.html للمستخدمين:
   mkdir -p ~/addcat-public ~/addcat-private
   cp index.html ~/addcat-public/
   cp admin.html ~/addcat-private/

2. شغّل خادم المستخدمين (عام - Port 8000):
   cd ~/addcat-public && python -m http.server 8000

3. افتح تبويباً جديداً في Termux وشغّل خادم المطور (خاص - Port 8001):
   cd ~/addcat-private && python -m http.server 8001

4. افتح في المتصفح:
   - للمستخدمين:  http://127.0.0.1:8000/index.html
   - للمطور فقط:  http://127.0.0.1:8001/admin.html  (كلمة المرور: addcat123)

النشر بعد التعديل:
------------------
عندما تضغط "Publish to User Server" داخل admin.html سيتم تحميل نسخة index.html الجديدة.
استبدل بها ملف ~/addcat-public/index.html فقط!

ملاحظة أمان:
------------
- لا تضع admin.html أبداً داخل مجلد addcat-public.
- جميع ذكريات وتعلّم الذكاء الخاص تُحفظ محلياً في متصفحك (localStorage) فقط ولا تُرسل لأي خادم خارجي.
