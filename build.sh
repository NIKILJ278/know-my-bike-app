set -e
# Works in this branch, or alone: then it fetches the branch first.
SRC=.
if [ ! -f index.html ]; then
  git clone -q --depth 1 -b website https://github.com/NIKILJ278/know-my-bike-app src
  SRC=src
fi
echo "27891274d3e9047cb8a4a32bbca015e54d59a3277bbbc8a9811e2f2d9bb90701  $SRC/Know-my-bike.apk" | sha256sum -c -
mkdir -p public
cp -r $SRC/index.html $SRC/styles.css $SRC/main.js $SRC/*.woff2 $SRC/img $SRC/Know-my-bike.apk public/
sed -i "s/SITE_HOST/${VERCEL_PROJECT_PRODUCTION_URL:-know-my-bike.vercel.app}/g" public/index.html
grep SITE_HOST public/index.html && exit 1
grep 'og:image"\|og:url' public/index.html
ls -R public
